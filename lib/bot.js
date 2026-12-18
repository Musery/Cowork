// 编排层：渠道 ↔ 引擎 ↔ 存储 + 同事"群内 @ 转发"驱动 + 发送失败可见化。平台无关。
const path = require("path");
const fs = require("fs");
const { createStore } = require("./store");
const { listEmployees } = require("./roster");
const { matchCron } = require("./cron");
const MAX_HOP = parseInt(process.env.COWORK_MAX_HOP || "4", 10); // 接力最多 4 次往返即止
// 纯寒暄/致谢/道别不再触发接力，避免两个员工互相“拜拜”无限往返
const FAREWELL_RE = /拜拜|再见|回头见|先这样|不客气|不用谢|告辞|辛苦啦|辛苦你|\bbye\b|goodbye|see you/i;
const isFarewell = t => FAREWELL_RE.test(String(t || ""));

function createBot(opts) {
  const { channel, cfg, storeDir, myName } = opts;
  const engine = opts.engine || require("./engine");
  const store = createStore(storeDir);
  const ALLOW = new Set(cfg.allowedUsers || cfg.allowedOpenIds || []);
  let chain = Promise.resolve();
  const enqueue = task => { chain = chain.then(task, task); return chain; };

  // 从 AI 回复解析隐藏的 [[SCHEDULE ...]] 登记标记，剥离后返回干净文本
  function extractSchedules(answer, chatId) {
    const created = [];
    const cleaned = String(answer).replace(/\[\[SCHEDULE\s+([^\]]*?)\]\]/g, (m, inner) => {
      const g = k => { const mm = inner.match(new RegExp(k + '="([^"]*)"')); return mm ? mm[1] : ""; };
      const cron = g("cron"), name = g("name"), prompt = g("prompt");
      if (cron && prompt) created.push({ id: Date.now() + "-" + Math.random().toString(36).slice(2, 6), name: name || "计划", cron, prompt, chatId, enabled: true, source: "chat" });
      return "";
    }).replace(/[ \t]+$/gm, "").trim();
    return { cleaned, created };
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
    if (sc.length) {
      lines.push("已登记的定时工作计划：");
      for (const x of sc) lines.push("- 「" + (x.name || "计划") + "」 cron=" + x.cron + " 指令：" + x.prompt);
      lines.push("规则：若用户的新请求与上面某条计划实质相同，请回复“该计划已存在”，不要重复登记，也不要输出 [[SCHEDULE]] 标记。");
    }
    return lines.join("\n") + "\n\n";
  }
  function relayTargets(answer) {
    return listEmployees().filter(e => e.name !== myName && answer.includes("@" + e.name));
  }
  function relayOut(answer, chatId, hop) {
    if (hop >= MAX_HOP || isFarewell(answer)) return []; // 超次数 或 只是道别 → 不再转发，终结往返
    const targets = relayTargets(answer);
    for (const e of targets) createStore(e.dir).appendInbox({ chatId, from: myName, text: answer, hop: hop + 1 });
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
    try {
      if (text === "/new") { store.clearSid(chatId); store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderId, input: text, output: "[已重置会话]", type: "cmd", elapsedMs: 0 }); return safeSend(chatId, "已开启新会话。", { sender: senderId, input: text, hop }); }
      if (!msg.relay && !msg.schedule && ALLOW.size && !ALLOW.has("*") && !ALLOW.has(senderId))
        return safeSend(chatId, "尚未授权。你的用户 ID：" + senderId + "\n请把它加入本机器人配置 bridge.json 的 allowedUsers（填 * 放开所有人，不建议）。", { sender: senderId, input: text, hop });
      const canReact = channel.supportsReact === true && !!msg.messageId;
      if (canReact) { try { await channel.react(msg.messageId, "start"); } catch (e) {} }
      else if (!msg.relay && !msg.schedule) { await safeSend(chatId, "思考中…", { sender: senderTag, input: text, hop }); }
      const sid = store.getSid(chatId);
      const body = msg.schedule ? ("【定时任务：" + (msg.scName || "计划") + "】\n" + text) : msg.relay ? ("【同事 " + msg.from + " 在群里 @ 了你，请接力处理】\n" + text) : text;
      const prompt = (msg.schedule ? "" : conversationContext()) + body;
      const r = await engine.ask({ cwd: cfg.codexCwd, sid, prompt, model: cfg.model, sandbox: cfg.sandbox, reasoningEffort: cfg.reasoningEffort });
      if (!sid && r.newSessionId) store.setSid(chatId, r.newSessionId);
      const { cleaned, created } = extractSchedules(r.answer, chatId);
      const added = created.length ? persistSchedules(created) : 0;
      if (added) console.log("[schedule] " + myName + " 通过对话登记 " + added + " 个计划" + (created.length > added ? ("（已忽略 " + (created.length - added) + " 个重复）") : ""));
      const shown = cleaned || "（已处理）";
      const ok = await safeSend(chatId, shown, { sender: senderTag, input: text, hop });
      if (canReact) { try { await channel.react(msg.messageId, "end"); } catch (e) {} }
      store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderTag, input: text, output: shown, type: msg.schedule ? "schedule" : (msg.relay ? "relay" : "chat"), hop, elapsedMs: Date.now() - t0, sessionId: store.getSid(chatId) || null, delivered: ok, addedSchedules: added || undefined });
      if (ok) { const fwd = relayOut(cleaned, chatId, hop); if (fwd.length) console.log("[relay] " + myName + " → @" + fwd.join(",@") + " (hop=" + hop + ")"); }
    } catch (e) {
      store.record({ ts: new Date(t0).toISOString(), chatId, sender: senderTag, input: text, output: "[内部错误] " + e.message, type: "error", elapsedMs: Date.now() - t0 });
      await safeSend(chatId, "（处理出错）" + e.message, { sender: senderTag, input: text, hop });
    }
  }

  function startRelay(intervalMs) {
    return setInterval(() => {
      for (const it of store.drainInbox()) {
        if ((it.hop || 0) > MAX_HOP) { console.log("[relay] " + myName + " 丢弃超跳数消息 hop=" + it.hop); continue; }
        enqueue(() => handle({ chatId: it.chatId, senderId: "", text: it.text, relay: true, from: it.from, hop: it.hop || 1 }));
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
          enqueue(() => handle({ chatId: sc.chatId, senderId: "schedule", text: sc.prompt, schedule: true, scName: sc.name, hop: 0 }));
        }
      }
    }, intervalMs || 20000);
  }
  return { start: () => channel.start(msg => enqueue(() => handle(msg))), startRelay, startScheduler, handle, relayOut, store, channel };
}
module.exports = { createBot, MAX_HOP };
