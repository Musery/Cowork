// Codex app-server 持久会话载体：以 stdio JSON-RPC 驱动 `codex app-server`，支持在一个活动轮次(turn)中注入新消息(steer)。
// 与一次性 `codex exec` 并存：exec 仍用于分身/只读生成等场景；本模块为"主对话轮次"提供 steer 能力。平台无关、零新增依赖。
const path = require("path");
const { spawn } = require("node:child_process");
const DEAD = 30000; // 进程判死阈值(启动后 30s 仍未 ready 则视为失败)

// 一次 app-server 会话连接：spawn `codex app-server`，initialize 握手，之后可 thread/turn/steer。
// opts: { CXJS, NODE, env, onLog }
function connect(opts) {
  const CXJS = opts.CXJS, NODE = opts.NODE, env = opts.env || process.env;
  const p = spawn(NODE, [CXJS, "app-server"], { cwd: "/tmp", env, detached: process.platform !== "win32", windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  let idc = 0; const pend = new Map(); let buf = "";
  let alive = true, errtail = "";
  const notifiers = { item: [], turnCompleted: [], any: [] }; // 事件订阅
  p.stdout.on("data", (d) => {
    buf += d; let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.id != null && pend.has(m.id)) { const w = pend.get(m.id); pend.delete(m.id); m.error ? w.rej(new Error(errText(m.error))) : w.res(m.result); }
      else if (m.method) { if (m.method.indexOf("item/") === 0) fire("item", m); fire("any", m); }
    }
  });
  p.stderr.on("data", (d) => { const s = ("" + d).trim(); if (s) { errtail = (errtail + "\n" + s).slice(-4000); } });
  p.on("exit", () => { alive = false; for (const w of pend.values()) { try { w.rej(new Error("app-server 进程已退出")); } catch {} } pend.clear(); });
  p.on("error", () => { alive = false; });
  function fire(k, m) { for (const fn of notifiers[k]) { try { fn(m); } catch {} } }
  function send(o) { try { p.stdin.write(JSON.stringify(o) + "\n"); } catch {} }
  function req(method, params, to) {
    return new Promise((res, rej) => {
      if (!alive) return rej(new Error("app-server 未就绪"));
      const id = ++idc; pend.set(id, { res, rej }); send({ jsonrpc: "2.0", id, method, params: params || {} });
      if (to) setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej(new Error("timeout " + method)); } }, to);
    });
  }
  function errText(e) { try { return (e && (e.message || e.code)) ? JSON.stringify(e) : String(e); } catch { return String(e); } }
  return {
    get alive() { return alive; },
    get errtail() { return errtail; },
    on: (k, fn) => { if (notifiers[k]) notifiers[k].push(fn); },
    notify: (method, params) => send({ jsonrpc: "2.0", method, params: params || {} }),
    req,
    kill() { alive = false; try { p.kill("SIGKILL"); } catch {} },
  };
}
// 会话：一个 app-server 连接 + 一个 thread。turn() 开新轮并流式回调 onMessage；活动轮内可 steer() 注入。
// opts 透传给 connect（CXJS/NODE/env），另含 { cwd, model, sandbox, reasoningEffort, network, threadId(可选resume), onMessage }
async function createSession(opts) {
  const c = connect(opts);
  const ivTimeout = setTimeout(() => { if (!c.ready) { try { c.kill(); } catch {} } }, DEAD);
  // initialize 握手
  await c.req("initialize", { clientInfo: { name: "cowork", version: "1" }, capabilities: {} }, 12000);
  c.notify("initialized", {});
  clearTimeout(ivTimeout);
  const cfg = {}; if (opts.model) cfg.model = opts.model; if (opts.reasoningEffort) cfg.model_reasoning_effort = opts.reasoningEffort;
  if (opts.network) cfg.sandbox_workspace_write = { network_access: true };
  const base = { cwd: opts.cwd || "/tmp", sandbox: opts.sandbox || "workspace-write", approvalPolicy: "never" };
  if (Object.keys(cfg).length) base.config = cfg;
  let threadId;
  if (opts.threadId) {
    try { const rs = await c.req("thread/resume", Object.assign({ threadId: opts.threadId }, base), 12000); threadId = (rs.thread && (rs.thread.id || rs.thread.sessionId)) || opts.threadId; }
    catch (e) { const ts = await c.req("thread/start", base, 12000); threadId = ts.thread && (ts.thread.id || ts.thread.sessionId); }
  } else {
    const ts = await c.req("thread/start", base, 12000); threadId = ts.thread && (ts.thread.id || ts.thread.sessionId);
  }
  if (!threadId) { try { c.kill(); } catch {} throw new Error("thread 未建立"); }

  let E = opts.onMessage || null;
  const S = {
    threadId,
    activeTurnId: null,
    _agentText: "", _whole: "",
    _pending: null, // { resolve, final }
    alive: true,
  };
  // 订阅 item 事件：agentMessage 文本流式回调 + 累积最终答案
  c.on("item", (m) => {
    const pj = m.params || {}; const it = pj.item;
    if (m.method === "item/agentMessage/delta" && pj.delta) { S._agentText += pj.delta; }
    if (m.method === "item/completed" && it && it.type === "agentMessage" && it.text) { S._whole = it.text; if (E) { try { E(String(it.text), false); } catch {} } }
  });
  // turn/completed 收尾（由 _pending 消费）
  c.on("any", (m) => {
    if (m.method === "turn/completed" && S._pending) {
      const pj = m.params || {}; const t = pj.turn || {}; const done = S._pending; S._pending = null; S.activeTurnId = null;
      const finalText = (t && lastAgentText(t)) || S._whole || S._agentText || "";
      if (opts.onMessage && done.needFinalBroadcast && finalText) { /* 让 bot 决定是否补发 */ }
      done.resolve({ answer: String(finalText).trim(), turnId: t.id || null, status: t.status || "completed", error: t.error || null });
    }
  });
  function lastAgentText(turn) { const items = turn.items || []; for (let i = items.length - 1; i >= 0; i--) { const it = items[i]; if (it && it.type === "agentMessage" && it.text) return it.text; } return ""; }
  // 开新轮（当前无活动轮时）。返回 Promise<{answer,...}>
  S.turn = (text, timeoutMs) => {
    if (!c.alive) { S.alive = false; return Promise.reject(new Error("app-server 连接已断开")); }
    if (S.activeTurnId) return Promise.reject(new Error("已有活动轮次(应改用 steer)"));
    S._agentText = ""; S._whole = "";
    return (async () => {
      const st = await c.req("turn/start", { threadId, input: [{ type: "text", text: String(text) }] }, 15000);
      S.activeTurnId = (st.turn && st.turn.id) || st.turnId || null;
      return new Promise((resolve, reject) => {
        let done = false; const timer = setTimeout(() => { if (!done) { done = true; S._pending = null; reject(new Error("turn 超时")); } }, timeoutMs || 180000);
        S._pending = { resolve: (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } }, needFinalBroadcast: false };
        c.onceExit = null;
      });
    })();
  };
  // 向活动轮注入（steer）。无活动轮则抛错，由调用方回退为 turn()。
  S.steer = async (text) => {
    if (!c.alive || !S.activeTurnId) { const e = new Error("NO_ACTIVE_TURN"); e.code = "NO_ACTIVE_TURN"; throw e; }
    await c.req("turn/steer", { threadId, expectedTurnId: S.activeTurnId, input: [{ type: "text", text: String(text) }] }, 10000);
    return true;
  };
  S.interrupt = async () => { if (S.activeTurnId) { try { await c.req("turn/interrupt", { threadId, turnId: S.activeTurnId }, 8000); } catch {} S.activeTurnId = null; if (S._pending) { const d = S._pending; S._pending = null; d.resolve({ answer: "", status: "interrupted", error: null, interrupted: true }); } } };
  S.setOnMessage = function (fn) { E = fn || null; };
  S.dispose = () => { S.alive = false; try { c.kill(); } catch {} };
  S.raw = c;
  return S;
}
module.exports = { connect, createSession };
