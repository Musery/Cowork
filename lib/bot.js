// 编排层：渠道 ↔ 引擎 ↔ 存储 + 同事"分身委派"协作（私有会话，任务完成即销毁）+ 发送失败可见化。平台无关。
const path = require("path");
const fs = require("fs");
const { createStore } = require("./store");
const { listEmployees } = require("./roster");
const { matchCron } = require("./cron");
const capabilities = require("./capabilities");
// 分身委派：一条用户消息里主员工最多往返几轮"委派→整合"，超限即止，杜绝循环。
const MAX_DELEGATE = parseInt(process.env.COWORK_MAX_DELEGATE || "2", 10);
// 解析隐藏标记 [[TAG ...]]（与 SCHEDULE/SKILL/MEMORY/FILE 同构），剥离后对用户不可见。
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
// 简易相似度：字符集重叠比例；阈值 0.6 视为"同类技能"。
function skillSimilarity(a, b) {
  var norm = function (t) { return String(t || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, ""); };
  var na = norm(a), nb = norm(b); if (!na || !nb) return 0;
  var setA = new Set(na.split("")), setB = new Set(nb.split(""));
  var inter = 0; setA.forEach(function (c) { if (setB.has(c)) inter++; });
  return inter / Math.max(setA.size, setB.size);
}

function createBot(opts) {
  const { channel, cfg, storeDir, myName } = opts;
  const engine = opts.engine || require("./engine");
  const store = createStore(storeDir);
  const ALLOW = new Set(cfg.allowedUsers || cfg.allowedOpenIds || []);
  const queues = new Map(); // chatId -> 串行链：同会话有序，跨会话并发
  const running = new Set(); // 正在处理中的 chatId
  const aborted = new Set(); // 被 /stop 打断、待收尾的 chatId
  const sess = new Map(); // chatId -> app-server 会话(可 steer 注入)。失败则回退 exec
  const hasMcp = (c) => ((c && c.enabledMcps) || []).length > 0;
  const enqueueFor = (chatId, task) => {
    const prev = queues.get(chatId) || Promise.resolve();
    const next = prev.then(task, task);
    queues.set(chatId, next);
    const done = () => { if (queues.get(chatId) === next) queues.delete(chatId); };
    next.then(done, done);
    return next;
  };

  // 从 AI 回复解析隐藏的 [[SCHEDULE ...]] 登记标记，剥离后返回干净文本。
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
  // 智能上下文：把"身份 + 已登记的定时计划 + 能力 + 记忆"注入对话，让模型自知现状，从源头避免重复登记。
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
  // 解析自我学习标记 [[SKILL ...]] / [[MEMORY ...]] / [[FILE ...]]，返回剥离后的文本与待沉淀项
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
  // 剔除 [[TAG ...]] 隐藏标记（仅用于流式过程播报，避免把标记原样发给用户；不改动正文其余部分）
  function stripMarkersRaw(t) {
    return String(t).replace(/\[\[[^\]]*\]\]/g, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  }
  // 通用沉淀：技能写入该员工 <codexCwd>/.codex/skills（员工级隔离），记忆写入该员工 memory.jsonl（去重）。
  // 同类检测：同名→覆盖；字符重叠≥0.6→加 _v2/_v3 后缀避免静默覆盖。返回统计。
  function persistLearnFor(who, codexCwd, memStore, res) {
    var ns = 0, nm = 0;
    var skillsDir = path.join(codexCwd, ".codex", "skills");
    for (var i = 0; i < res.skills.length; i++) {
      try {
        var sl = slugSkillName(res.skills[i].name);
        var existing = capabilities.listSkillsFor(codexCwd);
        var exact = existing.filter(function (x) { return x.id === sl; });
        if (exact.length) { capabilities.addSkill(sl, skillMdOf(res.skills[i], who), skillsDir); console.log("[learn] " + who + " skill 覆盖同名: " + sl); ns++; continue; }
        var similar = existing.filter(function (x) { return skillSimilarity(x.id, sl) >= 0.6; });
        var finalName = sl;
        if (similar.length) {
          var maxVer = 0;
          for (var k = 0; k < existing.length; k++) {
            var m = existing[k].id.match(new RegExp("^" + sl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "_(v)(\\d+)$"));
            if (m) maxVer = Math.max(maxVer, +m[2]);
          }
          finalName = sl + "_v" + (maxVer + 1);
          console.log("[learn] " + who + " skill 近似同类 '" + sl + "' 已存在，改存 '" + finalName + "'");
        }
        capabilities.addSkill(finalName, skillMdOf(res.skills[i], who), skillsDir); ns++;
      } catch (e) { console.error("[learn] skill 失败:", e.message); }
    }
    if (res.memories && res.memories.length) nm = memStore.appendMemory(res.memories);
    return { skills: ns, memories: nm };
  }
  // 解析出的本地文件逐个用渠道发送；权限/发送失败由渠道错误信息回话，并记入工作记录
  async function deliverFiles(chatId, files) {
    for (const fp of files) {
      try { await channel.sendFile(chatId, fp); }
      catch (e) {
        console.error("[file-fail] " + fp + " : " + e.message);
        await safeSend(chatId, e.message, { sender: myName, input: "" });
      }
    }
  }
  // 发送并捕获失败：失败写入工作记录（type:sendfail），管理台可见
  async function safeSend(chatId, text, meta) {
    try { await channel.send(chatId, text); return true; }
    catch (e) {
      const reason = /not in chat|不在|100033|bot.*chat/i.test(e.message) ? "机器人可能不在该群" : "发送失败";
      store.record({ ts: new Date().toISOString(), chatId, sender: meta.sender || "", input: meta.input || "", output: "【" + reason + "】" + e.message, type: "sendfail" });
      console.error("[send-fail] " + myName + " → " + chatId + " : " + reason + " (" + e.message + ")");
      return false;
    }
  }
  // 过程播报：把"正在请谁协助 / 已获反馈 / 汇总中"等中间信息主动发给用户（不依赖表情权限），并记入工作日志(type:progress)。
  // 与最终答复分开：✅ 仅在最终答复后触发，过程中绝不结束。
  async function progress(chatId, text, input, senderTag) {
    await safeSend(chatId, text, { sender: senderTag, input: input || "" });
    try { store.record({ ts: new Date().toISOString(), chatId, sender: senderTag, input: input || "", output: text, type: "progress" }); } catch (e) {}
  }
  // 按名取某员工档案（bridge.json + 目录），供分身调用
  function employeeByName(n) {
    const e = listEmployees().find(x => x.name === n); if (!e) return null;
    let c = {}; try { c = JSON.parse(fs.readFileSync(path.join(e.dir, "bridge.json"), "utf-8")); } catch {}
    return { name: n, dir: e.dir, cfg: c };
  }
  // 为分身拼装"全部档案信息"上下文：身份 + 灵魂 + MCP + 技能 + 记忆 + 协作约束（禁止再外呼）
  function buildProfile(B, bStore) {
    const c = B.cfg, dir = c.codexCwd || B.dir;
    const lines = ["【系统注入·你的分身档案（这是你作为同事「" + B.name + "」被临时召唤执行单个任务时的身份）】", "身份：" + B.name + (c.role ? "（" + c.role + "）" : "")];
    if (c.soul) lines.push("灵魂设定：" + String(c.soul).replace(/\n+/g, " ").trim());
    const mcps = capabilities.load().mcps.filter(m => (c.enabledMcps || []).includes(m.id));
    if (mcps.length) {
      lines.push("你已启用的 MCP 工具服务（已接入，可直接调用）：");
      for (const m of mcps) { const all = m.toolNames || []; const show = all.slice(0, 120); lines.push("- " + (m.label || m.id) + "（服务名 " + m.id + (all.length ? "；工具：" + show.join(", ") : "") + "）"); }
    }
    const sk = capabilities.listSkillsFor(dir);
    if (sk.length) { lines.push("你可用的技能："); for (const x of sk) lines.push("- " + (x.name || x.id) + (x.description ? "：" + x.description : "")); }
    const mem = bStore.readMemory(20);
    if (mem.length) { lines.push("你的历史记忆（供参考、避免重复犯错）："); for (const x of mem) lines.push("- " + x.note); }
    lines.push("协作约束：你是被「" + myName + "」临时召唤的分身，专注完成下面这一个任务并直接给出可交付结果；"
      + "**不要输出 [[CALL]] 调用其他同事**（分身不可再外呼，如确需他人协作，请在结果里说明，由主员工决定）；"
      + "如学到值得长期保留的经验，可输出 [[MEMORY note=\"…\"]] / [[SKILL …]] 标记，系统会把它们并入你本人的记忆与技能库；输出面向 IM，简洁务实，不确定就说明。");
    return lines.join("\n") + "\n\n";
  }
  // 调用同事分身：在 B 的工作目录起一个全新 Codex 会话（携 B 全部档案）→ 得结果 → 归并 B 的学习 → 销毁会话
  async function runClone(target, task, chatId) {
    const B = employeeByName(target);
    if (!B) return "（未找到同事「" + target + "」，请确认其已入职/档案存在）";
    if (B.name === myName) return "（不能调用自己）";
    const bCwd = B.cfg.codexCwd || B.dir, bStore = createStore(B.dir);
    const prompt = buildProfile(B, bStore) + "【主员工「" + myName + "」委托你完成以下任务，请直接给出结果】\n" + task;
    const r = await engine.ask({ cwd: bCwd, sid: null, prompt, model: B.cfg.model, sandbox: B.cfg.sandbox || "workspace-write", reasoningEffort: B.cfg.reasoningEffort || "low", network: hasMcp(B.cfg), abortKey: chatId, timeoutMs: 150000 });
    // 归并：分身的 SKILL/MEMORY 并入 B 本人；CALL/SCHEDULE/FILE 等其它标记从交给主员工的文本里剥离
    let out = r.answer || "";
    try {
      const cl = parseMarkers(out, "CALL"); out = cl.rest;
      if (cl.items.length) console.log("[clone] " + B.name + " 试图再外呼 " + cl.items.length + " 次，已忽略（分身不可嵌套调用）");
      const learned = extractLearn(out);
      out = learned.cleaned;
      if (learned.skills.length || learned.memories.length) {
        const stat = persistLearnFor(B.name, bCwd, bStore, learned);
        console.log("[clone-learn] " + B.name + " 归并技能 " + stat.skills + " 条 / 记忆 " + stat.memories + " 条");
        try { bStore.record({ ts: new Date().toISOString(), chatId: "(clone:" + myName + ")", sender: "clone-of:" + myName, input: task, output: learned.cleaned, type: "clone", elapsedMs: 0 }); } catch {}
      }
    } catch (e) { console.error("[clone-learn] " + B.name + ": " + e.message); }
    // 销毁分身会话（任务完成即销毁，不保留 sid）
    try { if (r.newSessionId) engine.deleteSession(r.newSessionId); } catch (e) { console.error("[clone-destroy]: " + e.message); }
    if (r.code === -1 || aborted.has(chatId)) return "（分身任务被中断或超时）";
    return (out || "").trim() || "（" + B.name + " 分身无有效回复）";
  }

  async function handle(msg) {
    const t0 = Date.now();
    const { chatId, senderId, text } = msg;
    const senderTag = senderId;
    running.add(chatId);
    const canReact = channel.supportsReact === true && !!msg.messageId; // 提前声明, catch 分支也要能撤下表情
    try {
      if (text === "/new") { const scx = sess.get(chatId); if (scx) { try { scx.dispose(); } catch (z) {} sess.delete(chatId); } store.clearSid(chatId); store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderId, input: text, output: "[已重置会话]", type: "cmd", elapsedMs: 0 }); return safeSend(chatId, "已开启新会话（记忆与技能保留）。", { sender: senderId, input: text }); }
      if (!msg.schedule && ALLOW.size && !ALLOW.has("*") && !ALLOW.has(senderId))
        return safeSend(chatId, "尚未授权。你的用户 ID：" + senderId + "\n请把它加入本机器人配置 bridge.json 的 allowedUsers（填 * 放开所有人，不建议）。", { sender: senderId, input: text });
      if (canReact) { try { await channel.react(msg.messageId, "start"); } catch (e) {} }
      else if (!msg.schedule) { await safeSend(chatId, "思考中…", { sender: senderTag, input: text }); }
      const body = msg.schedule ? ("【定时任务：" + (msg.scName || "计划") + "】\n" + text) : text;
      const bc = { any: false, last: "" }; // 记录已流式播报内容，用于最终答复去重（避免同一段发两遍）
      const emitProcess = async (t) => {
        const clean = stripMarkersRaw(t); if (!clean) return;
        bc.any = true; bc.last = clean;
        await safeSend(chatId, clean, { sender: senderTag, input: text });
        try { store.record({ ts: new Date().toISOString(), chatId, sender: senderTag, input: text, output: clean, type: "progress" }); } catch (e) {}
      };
      let sessObj = null, sessBroken = false;
      // 取/建本会话的 app-server 载体(可 steer)。失败则标记 sessBroken, 后续直接走 exec 回退。
      const askSession = async () => {
        if (sessObj && sessObj.alive) { sessObj._last = Date.now(); return sessObj; }
        if (sessBroken) return null;
        try {
          const sidp = store.getSid(chatId);
          sessObj = await engine.beginTurn({ cwd: cfg.codexCwd, model: cfg.model, sandbox: cfg.sandbox || "workspace-write", reasoningEffort: cfg.reasoningEffort, network: hasMcp(cfg), threadId: sidp || undefined, onMessage: emitProcess });
          sessObj._last = Date.now(); sess.set(chatId, sessObj); return sessObj;
        } catch (e) { sessBroken = true; console.error("[session] 初始化失败，本员工回退 exec: " + e.message); return null; }
      };
      const mainAsk = async (p) => {
        const s = await askSession();
        if (s) {
          try {
            if (s.setOnMessage) s.setOnMessage(emitProcess);
            const rr = await s.turn(p, 180000);
            store.setSid(chatId, s.threadId); // threadId 即 rollout id, parseSession/工作记录照常可读
            return { answer: rr.answer, code: 0, err: "", newSessionId: null };
          } catch (e) {
            console.error("[session] 轮次失败，本轮回退 exec: " + e.message);
            try { s.dispose(); } catch (z) {} sess.delete(chatId); sessObj = null;
          }
        }
        return engine.ask({ cwd: cfg.codexCwd, sid: store.getSid(chatId), prompt: p, model: cfg.model, sandbox: cfg.sandbox, reasoningEffort: cfg.reasoningEffort, network: hasMcp(cfg), abortKey: chatId, onMessage: emitProcess });
      };
      // 异常/中断收尾：撤下 🤔 但不打 ✅（用 abort），并明确提示"已中断未完成"
      const handleAbort = async () => {
        aborted.delete(chatId);
        if (canReact) { try { await channel.react(msg.messageId, "abort"); } catch (e) {} }
        await safeSend(chatId, "⚠️ 本次任务已中断（被停止或超时），未完成，请稍后重试。", { sender: senderTag, input: text });
        store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderTag, input: text, output: "[已中断]", type: "aborted", elapsedMs: Date.now() - t0 });
      };
      let sid = store.getSid(chatId);
      let r = await mainAsk((sid ? "" : conversationContext()) + body);
      if (aborted.has(chatId)) return await handleAbort();
      if (!sid && r.newSessionId) store.setSid(chatId, r.newSessionId);
      let answer = r.answer;
      // 分身委派循环：模型输出 [[CALL target task]] → 起分身执行 → 把结果回填让主员工再整合（最多 MAX_DELEGATE 轮）
      for (let round = 0; round < MAX_DELEGATE; round++) {
        const cm = parseMarkers(answer, "CALL");
        if (!cm.items.length) { answer = cm.rest; break; }
        const results = [];
        const names = cm.items.map(x => getAttr(x, "target")).filter(Boolean);
        if (names.length) await progress(chatId, "🔄 正在请同事「" + names.join("」「") + "」协助处理，请稍候…", text, senderTag);
        for (const inner of cm.items) {
          const target = getAttr(inner, "target"), task = getAttr(inner, "task");
          if (!target || !task) { results.push("（委派标记缺少 target 或 task，已忽略）"); continue; }
          console.log("[delegate] " + myName + " → 分身 " + target + "：" + String(task).slice(0, 60));
          const ro = await runClone(target, task, chatId);
          const brief = String(ro || "").replace(/\s+/g, " ").trim().slice(0, 80);
          await progress(chatId, "📥 「" + target + "」已完成反馈：" + (brief || "（无有效内容）"), text, senderTag);
          results.push("【同事「" + target + "」分身结果】\n" + ro);
        }
        if (aborted.has(chatId)) return await handleAbort();
        const rp = await mainAsk(cm.rest + "\n\n以上是同事分身返回的结果：\n\n" + results.join("\n\n") + "\n\n请据此整合出给用户的最终答复。如仍需其他同事协助可再次输出 [[CALL target=\"同事名\" task=\"…\"]]，否则不要再输出该标记。");
        if (aborted.has(chatId)) return await handleAbort();
        answer = rp.answer;
      }
      answer = parseMarkers(answer, "CALL").rest; // 兜底：剔除超限残留的委派标记，绝不外发给用户
      const { cleaned, created } = extractSchedules(answer, chatId);
      const added = created.length ? persistSchedules(created) : 0;
      if (added) console.log("[schedule] " + myName + " 通过对话登记 " + added + " 个计划" + (created.length > added ? ("（已忽略 " + (created.length - added) + " 个重复）") : ""));
      const learned = extractLearn(cleaned);
      const stat = (learned.skills.length || learned.memories.length) ? persistLearnFor(myName, cfg.codexCwd, store, learned) : { skills: 0, memories: 0 };
      if (stat.skills || stat.memories) console.log("[learn] " + myName + " 沉淀技能 " + stat.skills + " 条 / 记忆 " + stat.memories + " 条");
      const shown = learned.cleaned || "（已处理）";
      const dup = bc.any && bc.last && (bc.last === shown || bc.last.indexOf(shown) > -1 || shown.indexOf(bc.last) > -1);
      const ok = dup ? true : await safeSend(chatId, shown, { sender: senderTag, input: text });
      if (learned.files && learned.files.length) await deliverFiles(chatId, learned.files);
      if (canReact) { try { await channel.react(msg.messageId, "end"); } catch (e) {} }
      store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderTag, input: text, output: shown, type: msg.schedule ? "schedule" : "chat", elapsedMs: Date.now() - t0, sessionId: store.getSid(chatId) || null, delivered: ok, addedSchedules: added || undefined });
    } catch (e) {
      store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderTag, input: text, output: "[内部错误] " + e.message, type: "error", elapsedMs: Date.now() - t0 });
      if (canReact) { try { await channel.react(msg.messageId, "abort"); } catch (z) {} }
      await safeSend(chatId, "⚠️ 本次任务异常中断：" + e.message, { sender: senderTag, input: text });
    } finally {
      running.delete(chatId);
    }
  }

  // 入站分发：/stop 立即中断（绕过队列），其余按会话串行入队
  function onIncoming(msg) {
    const t = (msg.text || "").trim();
    if (t === "/stop") {
      const sc = sess.get(msg.chatId);
      if (sc && sc.activeTurnId) { try { sc.interrupt(); } catch (z) {} }
      if (running.has(msg.chatId)) { engine.abort(msg.chatId); aborted.add(msg.chatId); return safeSend(msg.chatId, "⏹ 已停止当前处理。", { sender: msg.senderId, input: t }); }
      return safeSend(msg.chatId, "当前没有正在处理的任务。", { sender: msg.senderId, input: t });
    }
    // 关键：本会话若正有活动轮次(app-server)，把新消息 steer 注入当前轮，而非排队干等。
    const sc2 = sess.get(msg.chatId);
    if (sc2 && sc2.alive && sc2.activeTurnId) { sc2.steer(t).then(function(){ console.log("[steer] injected into active turn"); }).catch(function(){ enqueueFor(msg.chatId, function(){ return handle(msg); }); }); return; }
    return enqueueFor(msg.chatId, () => handle(msg));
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
          enqueueFor(sc.chatId, () => handle({ chatId: sc.chatId, senderId: "schedule", text: sc.prompt, schedule: true, scName: sc.name }));
        }
      }
    }, intervalMs || 20000);
  }
  // 空闲回收：断开死会话；无活动轮次且 10 分钟未用则销毁 app-server 进程，避免长期堆积
  setInterval(() => {
    const now = Date.now();
    for (const [cid, sv] of sess) {
      if (!sv.alive) { sess.delete(cid); continue; }
      if (!sv.activeTurnId && now - (sv._last || 0) > 10 * 60000) { try { sv.dispose(); } catch (e) {} sess.delete(cid); console.log("[session] 空闲回收: " + cid); }
    }
  }, 60000).unref();
  return { start: () => channel.start(onIncoming), startScheduler, handle, onIncoming, runClone, store, channel };
}
module.exports = { createBot, MAX_DELEGATE };
