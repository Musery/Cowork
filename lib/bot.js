// 编排层：渠道 ↔ 引擎 ↔ 存储 + 同事"群内 @ 转发"驱动 + 发送失败可见化。平台无关。
const path = require("path");
const fs = require("fs");
const { createStore } = require("./store");
const { listEmployees } = require("./roster");
const { matchCron } = require("./cron");
const capabilities = require("./capabilities");
const MAX_HOP = parseInt(process.env.COWORK_MAX_HOP || "4", 10); // 接力最多 4 次往返即止
// 纯寒暄/致谢/道别不再触发接力，避免两个员工互相“拜拜”无限往返
const FAREWELL_RE = /拜拜|再见|回头见|先这样|不客气|不用谢|告辞|辛苦啦|辛苦你|\bbye\b|goodbye|see you/i;
const isFarewell = t => FAREWELL_RE.test(String(t || ""));
// 自我学习：解析模型回复里的隐藏标记 [[SKILL ...]] / [[MEMORY ...]]，与 [[SCHEDULE]] 同构——剥离后对用户不可见，转为可沉淀资产。
function parseMarkers(answer, tag) {
  var open = "[[" + tag + " ", close = "]]", items = [], out = String(answer);
  while (true) {
    var i = out.indexOf(open); if (i < 0) break;
    var j = out.indexOf(close, i); if (j < 0) break;
    items.push(out.slice(i + open.length, j));
    out = out.slice(0, i) + out.slice(j + close.length);
  }
  return { rest: out, items: items };
}
function getAttr(inner, key) {
  var k = key + "=\""; var i = inner.indexOf(k); if (i < 0) return "";
  var start = i + k.length, end = inner.indexOf("\"", start); if (end < 0) return "";
  return inner.slice(start, end);
}
function slugSkillName(n) {
  var t = String(n || "").trim();
  if (!t) return "skill-" + Date.now();
  var bad = [92, 47, 58, 42, 63, 34, 60, 62, 124], out = "";
  for (var i = 0; i < t.length; i++) { var ch = t.charAt(i); var c = t.charCodeAt(i);
    if (ch === " " || c === 9) { out += "-"; continue; }
    if (bad.indexOf(c) >= 0 || c < 32) continue;
    out += ch; }
  return out || ("skill-" + Date.now());
}
function skillMdOf(s, who) {
  var NL = String.fromCharCode(10);
  var desc = s.desc || ("由数字员工 " + who + " 自主学习沉淀的技能");
  return ["---", "name: " + s.name, "description: " + desc, "---", "", (s.body || ""), ""].join(NL);
}
const PENDING_TTL = parseInt(process.env.COWORK_PENDING_TTL || "600000", 10); // 协作待确认 10 分钟过期

function createBot(opts) {
  const { channel, cfg, storeDir, myName } = opts;
  const engine = opts.engine || require("./engine");
  const store = createStore(storeDir);
  const ALLOW = new Set(cfg.allowedUsers || cfg.allowedOpenIds || []);
  const pending = new Map(); // chatId -> {targets,text,hop} 待老板确认的协作请求
  const queues = new Map(); // chatId -> 串行链：同会话有序，跨会话并发
  const running = new Set(); // 正在处理中的 chatId
  const aborted = new Set(); // 被 /stop 打断、待收尾的 chatId
  const enqueueFor = (chatId, task) => {
    const prev = queues.get(chatId) || Promise.resolve();
    const next = prev.then(task, task);
    queues.set(chatId, next);
    const done = () => { if (queues.get(chatId) === next) queues.delete(chatId); };
    next.then(done, done);
    return next;
  };
  // 接力确认词可配置（bridge.json: relayConfirm / relayCancel），默认常见肯定/否定词
  const escRe = w => String(w).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const CONFIRM = (Array.isArray(cfg.relayConfirm) && cfg.relayConfirm.length ? cfg.relayConfirm : ["同意", "确认", "可以", "放行", "允许", "批准", "好的"]);
  const CANCEL = (Array.isArray(cfg.relayCancel) && cfg.relayCancel.length ? cfg.relayCancel : ["不用", "取消", "驳回", "算了", "放弃", "拒绝"]);
  const matchWord = (list, t) => list.some(w => w && new RegExp("^\\s*" + escRe(w) + "[。！!~\\s]*$", "i").test(t));
  const isYes = t => matchWord(CONFIRM, t);
  const isNo = t => matchWord(CANCEL, t);

  // 从 AI 回复解析隐藏的 [[SCHEDULE ...]] 登记标记，剥离后返回干净文本。
  // 复用与 SKILL/MEMORY/FILE 同款的 parseMarkers/getAttr，不再各写一套标记正则。
  function extractSchedules(answer, chatId) {
    const sk = parseMarkers(String(answer), "SCHEDULE");
    const created = [];
    for (const inner of sk.items) {
      const cron = getAttr(inner, "cron"), name = getAttr(inner, "name"), prompt = getAttr(inner, "prompt");
      if (cron && prompt) created.push({ id: Date.now() + "-" + Math.random().toString(36).slice(2, 6), name: name || "计划", cron, prompt, chatId, enabled: true, source: "chat" });
    }
    return { cleaned: sk.rest.replace(/[ \t]+$/gm, "").trim(), created };
  }
  // 计划语义身份：同一会话 + 同一 cron + 同一指令 视为同一条（name 仅展示用，不参与去重）
  function schedSig(s) { return (s.chatId || "") + "\u0001" + String(s.cron || "").trim() + "\u0001" + String(s.prompt || "").trim(); }
  function persistSchedules(list) {
    try {
      const bj = path.join(storeDir, "bridge.json");
      let c = {}; try { c = JSON.parse(fs.readFileSync(bj, "utf-8")); } catch {}
      c.schedules = c.schedules || [];
      const have = new Set(c.schedules.map(schedSig));
      let added = 0;
      for (const s of list) { const sig = schedSig(s); if (have.has(sig)) continue; have.add(sig); c.schedules.push(s); added++; }
      if (!added) return 0; // 语义重复（如 Codex resume 回显旧标记 / 消息重投），忽略且不写盘
      fs.writeFileSync(bj, JSON.stringify(c, null, 2) + "\n");
      cfg.schedules = c.schedules;
      return added;
    } catch (e) { console.error("[schedule] 持久化失败:", e.message); return 0; }
  }
  // 智能上下文：把“身份 + 已登记的定时计划”注入对话，让模型自知哪些计划已存在，从源头避免重复登记/回显标记
  function conversationContext() {
    const sc = (cfg.schedules || []).filter(x => x.enabled !== false);
    const lines = ["【系统注入·你的当前状态，仅供判断，请勿在回复中复述本段】", "身份：" + myName + (cfg.role ? "（" + cfg.role + "）" : "")];
    if (cfg.soul) lines.push("灵魂设定：" + String(cfg.soul).replace(/\n+/g, " ").trim());
    if (sc.length) {
      lines.push("已登记的定时工作计划：");
      for (const x of sc) lines.push("- 「" + (x.name || "计划") + "」 cron=" + x.cron + " 指令：" + x.prompt);
      lines.push("规则：若用户的新请求与上面某条计划实质相同，请回复“该计划已存在”，不要重复登记，也不要输出 [[SCHEDULE]] 标记。");
    }
    const mcps = capabilities.load().mcps.filter(m => (cfg.enabledMcps || []).includes(m.id));
    if (mcps.length) {
      lines.push("你已启用的 MCP 工具服务（已接入，可直接调用，无需读取任何配置文件）：");
      for (const m of mcps) { const all = m.toolNames || []; const cap = 120; const show = all.slice(0, cap); const more = all.length > show.length ? ("，已列前 " + show.length + " 个") : ""; lines.push("- " + (m.label || m.id) + "（服务名 " + m.id + (all.length ? "；共 " + all.length + " 个工具" + more + "：" + show.join(", ") : "") + "）"); }
    }
    const mem = store.readMemory(20);
    if (mem.length) {
      lines.push("你的历史记忆（自主学习沉淀，供参考、避免重复犯错）：");
      for (const x of mem) lines.push("- " + x.note);
    }
    return lines.join("\n") + "\n\n";
  }
  // 解析自我学习标记 [[SKILL ...]] / [[MEMORY ...]]，返回剥离后的文本与待沉淀项
  function extractLearn(answer) {
    var sk = parseMarkers(answer, "SKILL");
    var mm = parseMarkers(sk.rest, "MEMORY");
    var skills = [], memories = [];
    for (var i = 0; i < sk.items.length; i++) {
      var inner = sk.items[i];
      var name = getAttr(inner, "name"); if (!name) continue;
      skills.push({ name: name, desc: getAttr(inner, "desc"), body: getAttr(inner, "body") });
    }
    for (var k = 0; k < mm.items.length; k++) {
      var note = getAttr(mm.items[k], "note") || mm.items[k].trim();
      if (note) memories.push({ type: "note", note: note });
    }
    var ff = parseMarkers(mm.rest, "FILE");
    var files = [];
    for (var q = 0; q < ff.items.length; q++) { var fp = getAttr(ff.items[q], "path"); if (fp) files.push(fp); }
    return { cleaned: ff.rest, skills: skills, memories: memories, files: files };
  }
  // 简易相似度：将字符串转小写、去掉非字母数字、按词根比对重叠比例；阈值 0.6 视为"同类"。
  function skillSimilarity(a, b) {
    var norm = function(t){ return String(t||"").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g,""); };
    var na=norm(a), nb=norm(b); if (!na||!nb) return 0;
    var setA = new Set(na.split("")), setB = new Set(nb.split(""));
    var inter=0; setA.forEach(function(c){ if(setB.has(c)) inter++; });
    return inter / Math.max(setA.size, setB.size);
  }
  // 沉淀：技能写入本员工 <codexCwd>/.codex/skills（员工级隔离，Codex 以项目级发现并与全局技能合并），记忆写入本员工 memory.jsonl（去重）。返回统计。
  // 同类检测：同名→覆盖更新（新内容视为迭代）；字符重叠≥0.6→加 _v2/_v3 后缀避免静默覆盖；日志可观测。
  function persistLearn(res) {
    var ns = 0, nm = 0;
    var skillsDir = path.join(cfg.codexCwd, ".codex", "skills");
    for (var i = 0; i < res.skills.length; i++) {
      try {
        var sl = slugSkillName(res.skills[i].name);
        var existing = capabilities.listSkillsFor(cfg.codexCwd);
        var exact = existing.filter(function(x){ return x.id === sl; });
        if (exact.length) { // 同名：覆盖（视为技能迭代，记录日志）
          capabilities.addSkill(sl, skillMdOf(res.skills[i], myName), skillsDir);
          console.log("[learn] skill 覆盖同名: " + sl); ns++; continue;
        }
        var similar = existing.filter(function(x){ return skillSimilarity(x.id, sl) >= 0.6; });
        var finalName = sl;
        if (similar.length) { // 近似名：追加版本后缀，保留原技能不静默覆盖
          var maxVer = 0;
          for (var k = 0; k < existing.length; k++) {
            var m = existing[k].id.match(new RegExp("^" + sl.replace(/[.*+?^${}()|[\]\\]/g,"\\$&") + "_(v)(\d+)$"));
            if (m) maxVer = Math.max(maxVer, +m[2]);
          }
          finalName = sl + "_v" + (maxVer + 1);
          console.log("[learn] skill 近似同类 '" + sl + "' 已存在，改存 '" + finalName + "'");
        }
        capabilities.addSkill(finalName, skillMdOf(res.skills[i], myName), skillsDir); ns++;
      } catch (e) { console.error("[learn] skill 失败:", e.message); }
    }
    if (res.memories.length) nm = store.appendMemory(res.memories);
    return { skills: ns, memories: nm };
  }
  // 解析出的本地文件逐个用渠道发送；权限/发送失败由渠道错误信息回话，并按真实 hop 记入工作记录
  async function deliverFiles(chatId, files, hop) {
    for (const fp of files) {
      try { await channel.sendFile(chatId, fp); }
      catch (e) {
        console.error("[file-fail] " + fp + " : " + e.message);
        await safeSend(chatId, e.message, { sender: myName, input: "", hop: hop || 0 });
      }
    }
  }
  function relayTargets(answer) {
    return listEmployees().filter(e => e.name !== myName && answer.includes("@" + e.name));
  }
  // 不自动转发：把 @同事 登记为“待老板确认”的协作请求，返回被请求的同事名
  function relayOut(answer, chatId, hop) {
    if (hop >= MAX_HOP || isFarewell(answer)) return [];
    const targets = relayTargets(answer);
    if (targets.length) pending.set(chatId, { targets: targets.map(t => t.name), text: answer, hop, ts: Date.now() });
    return targets.map(t => t.name);
  }
  // 老板确认后真正转达：写入目标同事的收件箱（hop+1，仍受次数/道别约束）
  function relayForward(chatId) {
    const p = pending.get(chatId); if (!p) return [];
    const targets = listEmployees().filter(e => p.targets.includes(e.name));
    for (const e of targets) createStore(e.dir).appendInbox({ chatId, from: myName, text: p.text, hop: (p.hop || 0) + 1 });
    pending.delete(chatId);
    return targets.map(t => t.name);
  }
  // 发送并捕获失败：失败写入工作记录（type:sendfail），管理台可见
  async function safeSend(chatId, text, meta) {
    try { await channel.send(chatId, text); return true; }
    catch (e) {
      const reason = /not in chat|不在|100033|bot.*chat/i.test(e.message) ? "机器人可能不在该群" : "发送失败";
      store.record({ ts: new Date().toISOString(), chatId, sender: meta.sender || "", input: meta.input || "", output: "【" + reason + "】" + e.message, type: "sendfail", hop: meta.hop || 0 });
      console.error("[send-fail] " + myName + " → " + chatId + " : " + reason + " (" + e.message + ")");
      return false;
    }
  }

  async function handle(msg) {
    const t0 = Date.now();
    const { chatId, senderId, text } = msg;
    const hop = msg.hop || 0;
    const senderTag = msg.relay ? ("relay:" + msg.from) : senderId;
    running.add(chatId);
    try {
      if (text === "/new") { store.clearSid(chatId); store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderId, input: text, output: "[已重置会话]", type: "cmd", elapsedMs: 0 }); return safeSend(chatId, "已开启新会话（记忆与技能保留）。", { sender: senderId, input: text, hop }); }
      if (!msg.relay && !msg.schedule && ALLOW.size && !ALLOW.has("*") && !ALLOW.has(senderId))
        return safeSend(chatId, "尚未授权。你的用户 ID：" + senderId + "\n请把它加入本机器人配置 bridge.json 的 allowedUsers（填 * 放开所有人，不建议）。", { sender: senderId, input: text, hop });
      // 协作确认闸门（代码强制）：有待确认协作时，老板回复“同意/取消”决定是否转达
      if (!msg.relay && !msg.schedule && pending.has(chatId)) {
        const pend = pending.get(chatId);
        if (Date.now() - (pend.ts || 0) > PENDING_TTL) pending.delete(chatId); // 陈旧请求作废，避免很久后的“同意”误触发
        else {
        const tt = (text || "").trim();
        if (isYes(tt)) {
          const done = relayForward(chatId);
          store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderId, input: text, output: "已转达:" + (done.join(",") || "无"), type: "relay-approve", hop });
          return safeSend(chatId, done.length ? ("✅ 已转达给 " + done.join("、") + "，后续由对方处理。") : "（当前没有待确认的协作）", { sender: senderId, input: text, hop });
        }
        if (isNo(tt)) {
          pending.delete(chatId);
          return safeSend(chatId, "好的，已取消本次协作请求。", { sender: senderId, input: text, hop });
        }
        }
      }
      const canReact = channel.supportsReact === true && !!msg.messageId;
      if (canReact) { try { await channel.react(msg.messageId, "start"); } catch (e) {} }
      else if (!msg.relay && !msg.schedule) { await safeSend(chatId, "思考中…", { sender: senderTag, input: text, hop }); }
      const sid = store.getSid(chatId);
      const body = msg.schedule ? ("【定时任务：" + (msg.scName || "计划") + "】\n" + text) : msg.relay ? ("【同事 " + msg.from + " 在群里 @ 了你，请接力处理】\n" + text) : text;
      // 首轮(该会话尚无 sid)注入身份/记忆/MCP 上下文；续聊靠 Codex 历史自动携带，不再重复注入。
      const prompt = (sid ? "" : conversationContext()) + body;
      const r = await engine.ask({ cwd: cfg.codexCwd, sid, prompt, model: cfg.model, sandbox: cfg.sandbox, reasoningEffort: cfg.reasoningEffort, network: (cfg.enabledMcps || []).length > 0, abortKey: chatId });
      if (aborted.has(chatId)) { aborted.delete(chatId); if (canReact) { try { await channel.react(msg.messageId, "end"); } catch (e) {} } store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderTag, input: text, output: "[已停止]", type: "aborted", hop, elapsedMs: Date.now() - t0 }); return; }
      if (!sid && r.newSessionId) store.setSid(chatId, r.newSessionId);
      const { cleaned, created } = extractSchedules(r.answer, chatId);
      const added = created.length ? persistSchedules(created) : 0;
      if (added) console.log("[schedule] " + myName + " 通过对话登记 " + added + " 个计划" + (created.length > added ? ("（已忽略 " + (created.length - added) + " 个重复）") : ""));
      const learned = extractLearn(cleaned);
      const stat = (learned.skills.length || learned.memories.length) ? persistLearn(learned) : { skills: 0, memories: 0 };
      if (stat.skills || stat.memories) console.log("[learn] " + myName + " 沉淀技能 " + stat.skills + " 条 / 记忆 " + stat.memories + " 条");
      const shown = learned.cleaned || "（已处理）";
      const ok = await safeSend(chatId, shown, { sender: senderTag, input: text, hop });
      if (learned.files && learned.files.length) await deliverFiles(chatId, learned.files, hop);
      if (canReact) { try { await channel.react(msg.messageId, "end"); } catch (e) {} }
      store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderTag, input: text, output: shown, type: msg.schedule ? "schedule" : (msg.relay ? "relay" : "chat"), hop, elapsedMs: Date.now() - t0, sessionId: store.getSid(chatId) || null, delivered: ok, addedSchedules: added || undefined });
      if (ok) { const req = relayOut(cleaned, chatId, hop); if (req.length) { await safeSend(chatId, "🤝 这项工作需要 " + req.map(n => "@" + n).join(" ") + " 协助。老板回复「" + CONFIRM[0] + "」我就转达，回复「" + CANCEL[0] + "」作罢。", { sender: senderTag, input: text, hop }); console.log("[relay] " + myName + " 请求协作 → " + req.join(",") + "（待老板确认）"); } }
    } catch (e) {
      store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderTag, input: text, output: "[内部错误] " + e.message, type: "error", elapsedMs: Date.now() - t0 });
      await safeSend(chatId, "（处理出错）" + e.message, { sender: senderTag, input: text, hop });
    } finally {
      running.delete(chatId);
    }
  }

  // 入站分发：/stop 立即中断（绕过队列），其余按会话串行入队
  function onIncoming(msg) {
    const t = (msg.text || "").trim();
    if (t === "/stop") {
      if (running.has(msg.chatId)) { engine.abort(msg.chatId); aborted.add(msg.chatId); return safeSend(msg.chatId, "⏹ 已停止当前处理。", { sender: msg.senderId, input: t }); }
      return safeSend(msg.chatId, "当前没有正在处理的任务。", { sender: msg.senderId, input: t });
    }
    return enqueueFor(msg.chatId, () => handle(msg));
  }

  function startRelay(intervalMs) {
    return setInterval(() => {
      for (const it of store.drainInbox()) {
        if ((it.hop || 0) > MAX_HOP) { console.log("[relay] " + myName + " 丢弃超跳数消息 hop=" + it.hop); continue; }
        enqueueFor(it.chatId, () => handle({ chatId: it.chatId, senderId: "", text: it.text, relay: true, from: it.from, hop: it.hop || 1 }));
      }
    }, intervalMs || 3000);
  }
  // 定时工作计划：每分钟评估一次 cron，到点触发
  function startScheduler(intervalMs) {
    let lastEval = "";
    return setInterval(() => {
      const now = new Date();
      const key = now.getFullYear()+"-"+now.getMonth()+"-"+now.getDate()+"-"+now.getHours()+"-"+now.getMinutes();
      if (key === lastEval) return; lastEval = key;
      for (const sc of (cfg.schedules || [])) {
        if (sc.enabled === false || !sc.cron || !sc.prompt || !sc.chatId) continue;
        if (matchCron(sc.cron, now)) {
          console.log("[schedule] " + myName + " 触发「" + (sc.name || sc.cron) + "」");
          enqueueFor(sc.chatId, () => handle({ chatId: sc.chatId, senderId: "schedule", text: sc.prompt, schedule: true, scName: sc.name, hop: 0 }));
        }
      }
    }, intervalMs || 20000);
  }
  return { start: () => channel.start(onIncoming), startRelay, startScheduler, handle, onIncoming, relayOut, relayForward, pending, store, channel };
}
module.exports = { createBot, MAX_HOP };
