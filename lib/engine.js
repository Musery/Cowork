// AI 引擎层：Codex 是唯一底座。封装 exec/resume/会话文件解析/引擎管理，平台无关。
const fs = require("fs"), path = require("path"), os = require("os");
const { spawn } = require("node:child_process");
// Codex 可执行路径跨平台解析：优先 npm 全局根（覆盖 nvm/volta/自定义前缀），再退回各平台常见位置。
function resolveCodexBin() {
  const rel = ["@openai", "codex", "bin", "codex.js"];
  const cands = [];
  try { const root = require("node:child_process").execSync("npm root -g", { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] }).trim(); if (root) cands.push(path.join(root, ...rel)); } catch {}
  if (process.platform === "win32") { if (process.env.APPDATA) cands.push(path.join(process.env.APPDATA, "npm", ...rel)); }
  else { for (const pre of ["/usr/local", "/usr", path.join(os.homedir(), ".npm-global")]) cands.push(path.join(pre, "lib", "node_modules", ...rel)); }
  for (const c of cands) { try { if (fs.existsSync(c)) return c; } catch {} }
  return cands[0] || path.join(os.homedir(), ".codex", "codex.js");
}
const CXJS = resolveCodexBin();
const NODE = process.execPath;
const active = new Map(); // abortKey -> 运行中的 Codex 子进程，供 /stop 中断
const SESS = path.join(os.homedir(), ".codex", "sessions");
const stripAnsi = x => String(x).replace(/\x1b\[[0-9;]*m/g, "");
// 跨平台终止进程树：Windows 用 taskkill /T；类 Unix 先按进程组(-pid)再退回单进程。
function killTree(pid) {
  if (!pid) return;
  if (process.platform === "win32") { try { spawn("taskkill", ["/F", "/T", "/PID", String(pid)], { windowsHide: true }); } catch {} }
  else { try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch {} } }
}

function walkFiles(dir, ext) {
  const out = [];
  (function wk(d) { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const fp = path.join(d, e.name); if (e.isDirectory()) wk(fp); else if (!ext || e.name.endsWith(ext)) out.push(fp); } })(dir);
  return out;
}
function sessions() {
  const out = new Set();
  for (const fp of walkFiles(SESS, ".jsonl")) { const m = path.basename(fp).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/); if (m) out.add(m[0]); }
  return out;
}
function findSessionFile(sid) {
  if (!sid) return null;
  let hit = null, best = 0;
  for (const fp of walkFiles(SESS, ".jsonl")) if (path.basename(fp).includes(sid)) { const t = fs.statSync(fp).mtimeMs; if (t >= best) { best = t; hit = fp; } }
  return hit;
}
function parseSession(sid) {
  const fp = findSessionFile(sid);
  if (!fp) return { found: false, file: null, turns: [], tokens: null, meta: null };
  const turns = []; let tokens = null, meta = null;
  for (const l of fs.readFileSync(fp, "utf8").split("\n").filter(Boolean)) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o.type === "session_meta") meta = { session_id: (o.payload && o.payload.session_id) || sid, cwd: o.payload && o.payload.cwd };
    if (o.type === "token_usage_record") tokens = o.payload || o;
    if (o.type === "event_msg" && o.payload && o.payload.type === "item_completed" && o.payload.item) {
      const it = o.payload.item;
      if (it.type === "UserMessage") turns.push({ role: "user", text: (it.content || []).map(c => c.text).join("") });
      else if (it.type === "Reasoning") turns.push({ role: "reasoning", text: (it.summary_text || []).join("\n") });
      else if (it.type === "AgentMessage") turns.push({ role: "assistant", text: (it.content || []).map(c => c.text).join("") });
      else if (it.type === "FunctionCall" || it.type === "McpToolCall") turns.push({ role: "tool", tool: it.name, args: it.arguments || it.args });
    }
    if (o.type === "response_item" && o.payload && o.payload.type === "function_call") turns.push({ role: "tool", tool: o.payload.name, args: o.payload.arguments });
  }
  return { found: true, file: path.basename(fp), turns, tokens, meta };
}
// 中断某会话正在进行的 Codex 调用（/stop）
function abort(abortKey) { const p = active.get(abortKey); if (!p) return false; killTree(p.pid); active.delete(abortKey); return true; }
function lastAgentMessage(sid) { const t = parseSession(sid); const a = (t.turns || []).slice().reverse().find(x => x.role === "assistant"); return a ? a.text : ""; }
// 清理父(管理台/当前 harness)注入的 Codex 嵌套会话环境变量，避免内层 codex 误判自己已在某 runtime 会话中，
// 去连接对它不可达的「app runtime provisioning service」而报 provisioning service is unavailable。
const HARNESS_ENV_KEYS = ["CODEX_SESSION_ID", "CODEX_THREAD_ID", "CODEX_TOOL_CALL_ID", "CODEX_INTERNAL_ORIGINATOR_OVERRIDE", "CODEX_PERMISSION_PROFILE", "CODEX_VERSION"];
function childEnv() {
  const e = Object.assign({}, process.env);
  for (const k of HARNESS_ENV_KEYS) delete e[k];
  if (e.PATH) e.PATH = e.PATH.split(path.delimiter).filter(x => !x.includes(path.join(".codex", "tmp", "arg0"))).join(path.delimiter);
  return e;
}
function runCodex(args, cwd, timeoutMs, abortKey, onStdout) {
  return new Promise((resolve, reject) => {
    const outPipe = typeof onStdout === "function";
    const p = spawn(NODE, [CXJS, ...args], { cwd, env: childEnv(), detached: process.platform !== "win32", windowsHide: true, stdio: ["ignore", outPipe ? "pipe" : "ignore", "pipe"] });
    if (abortKey) active.set(abortKey, p);
    let err = ""; p.stderr.on("data", d => { err += d; if (err.length > 6000) err = err.slice(-6000); });
    if (outPipe) {
      let buf = "";
      p.stdout.on("data", d => { buf += d; let k; while ((k = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, k); buf = buf.slice(k + 1); if (line.trim()) { try { onStdout(line); } catch (e) {} } } });
      p.on("exit", () => { if (buf.trim()) { try { onStdout(buf); } catch (e) {} } });
    }
    p.on("error", reject);
    let done = false; const finish = code => { if (done) return; done = true; clearTimeout(t); if (abortKey) active.delete(abortKey); setTimeout(() => resolve({ code, err }), 400); };
    p.on("exit", code => finish(code));
    const t = setTimeout(() => { killTree(p.pid); finish(-1); }, timeoutMs || 180000);
  });
}
async function ask({ cwd, sid, prompt, model, sandbox, reasoningEffort, ephemeral, network, timeoutMs = 180000, abortKey, onMessage }) {
  const tmp = path.join(os.tmpdir(), `cx-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  const before = sessions();
  const a = ["exec", "--skip-git-repo-check", "--sandbox", sandbox || "workspace-write", "-o", tmp];
  // 需要过程播报时启用 --json，逐条捕获 Codex 的非思考正文（agent_message），跳过 reasoning（思考）。
  if (onMessage) a.push("--json");
  if (model) a.push("--model", model);
  if (reasoningEffort) a.push("-c", "model_reasoning_effort=" + reasoningEffort);
  // 启用 MCP 的员工需联网取数：project 级 config 的 network_access 受 trusted 目录门槛限制、在 exec 时不生效，改用会话标记强制放开沙箱网络。
  if (network) a.push("-c", "sandbox_workspace_write.network_access=true");
  if (ephemeral) a.push("--ephemeral");
  const args = sid ? [...a, "resume", sid, prompt] : [...a, prompt];
  try { fs.writeFileSync(tmp, ""); } catch {}
  let sawMessage = false;
  const onStdout = onMessage ? (line) => {
    let o; try { o = JSON.parse(line); } catch { return; }
    if (o && o.type === "item.completed" && o.item && o.item.type === "agent_message" && o.item.text) { sawMessage = true; try { onMessage(String(o.item.text)); } catch (e) {} }
  } : undefined;
  const { code, err } = await runCodex(args, cwd, timeoutMs, abortKey, onStdout);
  let answer = ""; try { if (fs.existsSync(tmp)) answer = fs.readFileSync(tmp, "utf8").trim(); } catch {}
  try { fs.unlinkSync(tmp); } catch {}
  let newSessionId = null; if (!sid) { for (const s of sessions()) if (!before.has(s)) { newSessionId = s; break; } }
  if (!answer) answer = lastAgentMessage(sid || newSessionId);
  if (!answer) answer = "（引擎调用失败 code=" + code + "）" + (err.split("\n").filter(Boolean).slice(-1)[0] || "");
  return { answer, code, err, newSessionId, streamed: sawMessage };
}
// ===== 可注入会话载体(app-server) =====
// 供 bot 主对话使用：一个会话可连续多轮 + 活动轮中 steer 注入 + 流式回调；失败由调用方回退 exec。
// 复用 childEnv 剥离 harness 变量；threadId 即 rollout 文件名内嵌 id，parseSession 仍可读，工作记录不受影响。
async function beginTurn(opts) {
  const as = require("./appserver");
  return as.createSession(Object.assign({ CXJS, NODE, env: childEnv() }, opts));
}
// ===== 引擎管理 =====
function readHead(fp, max) {
  max = max || 1048576; let fd;
  try { fd = fs.openSync(fp, "r"); const buf = Buffer.alloc(max); const n = fs.readSync(fd, buf, 0, max, 0); fs.closeSync(fd); const str = buf.slice(0, n).toString("utf8"); const nl = str.indexOf("\n"); return nl >= 0 ? str.slice(0, nl) : str; } catch (e) { try { fs.closeSync(fd); } catch {} return ""; }
}
function extractFields(line) {
  const g = k => { const m = line.match(new RegExp('"' + k + '"\\s*:\\s*"([^"]*)"')); return m ? m[1] : undefined; };
  const gn = k => { const m = line.match(new RegExp('"' + k + '"\\s*:\\s*(\\d+)')); return m ? +m[1] : undefined; };
  return { id: g("session_id") || g("id"), cwd: g("cwd"), timestamp: g("timestamp"), originator: g("originator"), cliVersion: g("cli_version"), source: g("source"), modelProvider: g("model_provider"), contextWindow: gn("context_window"), historyMode: g("history_mode") };
}
function sessionMeta(fp) {
  const line = readHead(fp); if (!line.includes("session_meta")) return null;
  try { const o = JSON.parse(line); if (o.type === "session_meta") { const pl = o.payload || {}; return { id: pl.session_id || pl.id, cwd: pl.cwd, timestamp: pl.timestamp, originator: pl.originator, cliVersion: pl.cli_version, source: pl.source, modelProvider: pl.model_provider, contextWindow: pl.context_window, historyMode: pl.history_mode }; } } catch {}
  return extractFields(line);
}
function listSessions() {
  const files = walkFiles(SESS, ".jsonl");
  files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return files.map(fp => { const st = fs.statSync(fp); const m = sessionMeta(fp) || {}; return { ...m, file: path.basename(fp), size: st.size, mtime: st.mtimeMs }; });
}
function sessionDetail(sid) {
  const fp = findSessionFile(sid); if (!fp) return { found: false };
  const line = readHead(fp, 4194304); let meta = null;
  try { const o = JSON.parse(line); if (o.type === "session_meta") { const pl = o.payload || {}; meta = { id: pl.session_id, cwd: pl.cwd, timestamp: pl.timestamp, originator: pl.originator, cliVersion: pl.cli_version, source: pl.source, modelProvider: pl.model_provider, contextWindow: pl.context_window, historyMode: pl.history_mode, baseInstructions: pl.base_instructions || "", workspaceRoots: pl.runtime_workspace_roots || [] }; } } catch { meta = sessionMeta(fp); }
  const parsed = parseSession(sid);
  return { found: true, file: path.basename(fp), meta, turns: parsed.turns, tokens: parsed.tokens };
}
function runCli(args, timeoutMs) {
  return new Promise(res => {
    const pr = spawn(NODE, [CXJS, ...args], { env: childEnv(), detached: process.platform !== "win32", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let o = "", e = ""; pr.stdout.on("data", d => o += d); pr.stderr.on("data", d => e += d);
    let done = false; const fin = code => { if (done) return; done = true; clearTimeout(t); res({ code, out: stripAnsi(o), err: stripAnsi(e) }); };
    pr.on("exit", fin); pr.on("error", er => fin("spawn_err:" + er.message));
    const t = setTimeout(() => { killTree(pr.pid); fin("timeout"); }, timeoutMs || 30000);
  });
}
async function doctor() { const r = await runCli(["doctor"], 60000); return { code: r.code, out: r.out, err: r.err }; }
async function version() { const r = await runCli(["--version"], 15000); return (r.out || r.err).trim(); }
async function deleteSession(sid) { return runCli(["delete", String(sid).replace(/[^0-9a-fA-F-]/g, "")]); }
async function archiveSession(sid) { return runCli(["archive", String(sid).replace(/[^0-9a-fA-F-]/g, "")]); }
module.exports = { ask, parseSession, sessions, findSessionFile, CXJS, NODE, SESS, killTree, abort, listSessions, sessionMeta, sessionDetail, doctor, version, deleteSession, archiveSession, runCli, childEnv, beginTurn };
