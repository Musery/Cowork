// 管理台后端（零外部依赖）：机器人 CRUD + 进程管理 + 历史/思考记录 + 品牌与平台元信息
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("node:child_process");
const engine = require("../lib/engine");
const channels = require("../lib/channels");
const capabilities = require("../lib/capabilities");
const { listEmployees } = require("../lib/roster");

const ROOT = path.join(__dirname, "..");
const BRIDGE = path.join(ROOT, "bridge.cjs");
const NODE = process.execPath;
const PORT = 8787;

// 品牌元信息（改名字只改这里，全局生效）
const META = {
  name: "同事",
  en: "Cowork",
  title: "同事 Cowork · AI 数字员工中枢",
  tagline: "雇佣 · 编排 · 管理你的 AI 数字员工团队",
  engine: "Codex",
  platforms: channels.platforms(),
};

const procs = {};
function botDirs() {
  const out = [];
  for (const e of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name === "admin" || e.name === "lib" || e.name === "_runtime" || e.name === "_probe" || e.name.startsWith(".")) continue;
    if (fs.existsSync(path.join(ROOT, e.name, "bridge.json"))) out.push(e.name);
  }
  return out;
}
const readCfg = name => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, name, "bridge.json"), "utf-8")); } catch { return null; } };
const writeCfg = (name, cfg) => fs.writeFileSync(path.join(ROOT, name, "bridge.json"), JSON.stringify(cfg, null, 2) + "\n");

const DEFAULT_SOUL = "严谨务实、简洁直接：先给结论再给依据；不臆测数据，不确定就明确说不确定；主动确认关键前提；涉及删除、外发、群发等不可逆操作前先请示。";
function buildAgentsMd(name, cfg) {
  const peers = listEmployees().filter(e => e.name !== name).map(e => e.name);
  const peerLine = peers.length ? ("你的同事有：" + peers.join("、") + "。需要协作时，在回复里写 @同事名 即可触发接力。") : "（当前团队暂无其他同事）";
  const skillHint = (cfg.enabledSkills && cfg.enabledSkills.length) ? ("\n\n## 建议技能\n优先使用这些技能完成任务：" + cfg.enabledSkills.join("、") + "。") : "";
  const schedNote = "\n\n## 定时任务能力\n当用户希望你定期/定时做某事（如\"每天9点提醒我…\"、\"每周一汇总…\"），在回复末尾另起一行附加登记标记（用户看不到，系统会自动登记）：\n[[SCHEDULE name=\"任务名\" cron=\"分 时 日 月 周\" prompt=\"到点执行的指令\"]]\ncron 例：每天9点=0 9 * * *，工作日9点=0 9 * * 1-5，每小时=0 * * * *，每周一9点=0 9 * * 1。登记后简短告知已设置即可，不要复述标记。";
  return "# " + name + "\n\n## 岗位\n" + (cfg.role || "（未设岗位）") + "\n\n## 灵魂设定 Soul\n" + (cfg.soul || DEFAULT_SOUL) + "\n\n## 工作约束\n- 删除 / 外发 / 群发 / 不可逆操作前先确认。\n- 输出面向 IM：简洁、纯文本为主。\n- 不臆测、不编造；不确定就说明。\n\n## 协作规范\n- 你与其他数字员工同处一个群。" + peerLine + "\n- 严禁绕过群、私下用 Codex/工具直接联系其他员工或向其它会话发消息；\n- 你只处理「当前会话被 @ 或无 @ 的群消息」，回复只发回当前会话。" + skillHint + schedNote + "\n";
}
function readHistory(name, limit = 200) {
  const f = path.join(ROOT, name, "history.jsonl");
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).slice(-limit).reverse().map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function botStatus(name) { const r = procs[name]; return r && r.status === "running" ? { running: true, pid: r.pid, uptime: Date.now() - r.startedAt } : { running: false, pid: r ? r.pid : null }; }
function startBot(name) {
  if (procs[name] && procs[name].status === "running") return { ok: false, msg: "已在运行" };
  const cfgPath = path.join(ROOT, name, "bridge.json"), logFile = path.join(ROOT, name, "runtime.log");
  const cfg = readCfg(name) || {};
  try {
    const codexDir = cfg.codexCwd || path.join(ROOT, name);
    const cfgToml = path.join(codexDir, ".codex", "config.toml");
    const toml = capabilities.buildMcpToml(cfg.enabledMcps || []);
    if (toml) { fs.mkdirSync(path.dirname(cfgToml), { recursive: true }); fs.writeFileSync(cfgToml, toml); }
    else if (fs.existsSync(cfgToml)) { fs.unlinkSync(cfgToml); }
    fs.writeFileSync(path.join(codexDir, "AGENTS.md"), buildAgentsMd(name, cfg));
  } catch (e) { console.error("inject config:", e.message); }
  const child = spawn(NODE, [BRIDGE, cfgPath], { cwd: ROOT, detached: process.platform !== "win32", windowsHide: true });
  const rec = { child, pid: child.pid, status: "running", log: [], startedAt: Date.now() };
  procs[name] = rec;
  const push = d => { const s = d.toString(); rec.log.push(s); if (rec.log.length > 500) rec.log.shift(); try { fs.appendFileSync(logFile, s); } catch {} };
  child.stdout.on("data", push); child.stderr.on("data", push);
  child.on("exit", code => { rec.status = "stopped"; push("\n[process exited code=" + code + "]\n"); });
  try { const c = readCfg(name) || {}; c.autoStart = true; writeCfg(name, c); } catch {}
  return { ok: true, pid: child.pid };
}
function stopBot(name) { const r = procs[name]; if (!r || r.status !== "running") return { ok: false, msg: "未在运行" }; engine.killTree(r.pid); r.status = "stopped"; return { ok: true }; }

function json(res, code, obj) { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(obj)); }
function readBody(req) { return new Promise(r => { let b = ""; req.on("data", c => b += c); req.on("end", () => { try { r(b ? JSON.parse(b) : {}); } catch { r({}); } }); }); }

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost"); const p = u.pathname;
  try {
    if (req.method === "GET" && (p === "/" || p === "/index.html")) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return res.end(fs.readFileSync(path.join(__dirname, "index.html"))); }
    if (req.method === "GET" && p === "/app.js") { res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" }); return res.end(fs.readFileSync(path.join(__dirname, "app.js"))); }
    if (req.method === "GET" && p === "/styles.css") { res.writeHead(200, { "Content-Type": "text/css; charset=utf-8" }); return res.end(fs.readFileSync(path.join(__dirname, "styles.css"))); }

    if (p === "/api/meta") return json(res, 200, META);
    if (p === "/api/capabilities" && req.method === "GET") return json(res, 200, capabilities.load());
    if (p === "/api/capabilities" && req.method === "PUT") { const b = await readBody(req); capabilities.save({ mcps: b.mcps || [], skills: b.skills || [] }); return json(res, 200, { ok: true }); }
    if (p === "/api/bots" && req.method === "GET") {
      const list = botDirs().map(name => {
        const c = readCfg(name) || {}; const st = botStatus(name);
        const plat = c.platform || "feishu"; const pl = META.platforms.find(x => x.id === plat) || { label: plat };
        const h = readHistory(name, 100000); return { name, role: c.role || "", department: c.department || "", platform: plat, platformLabel: pl.label, appId: c.appId, model: c.model || "", sandbox: c.sandbox || "workspace-write", allowedCount: (c.allowedUsers || c.allowedOpenIds || []).length, configured: !!(c.appId && String(c.appId).startsWith("cli_") && !String(c.appId).includes("填")), running: st.running, pid: st.pid, uptime: st.uptime || 0, workload: h.length, lastActive: (h[0] && h[0].ts) || null, enabledMcps: c.enabledMcps || [], reasoningEffort: c.reasoningEffort || "low" };
      });
      return json(res, 200, { bots: list, root: ROOT });
    }
    if (p === "/api/dashboard" && req.method === "GET") {
      const all = botDirs(); let records = 0, today = 0; const chats = new Set();
      const ymd = new Date().toISOString().slice(0, 10);
      for (const nm of all) { const h = readHistory(nm, 100000); records += h.length; for (const r of h) { if (r.chatId) chats.add(r.chatId); if (String(r.ts || "").slice(0, 10) === ymd) today++; } }
      const onDuty = all.filter(nm => procs[nm] && procs[nm].status === "running").length;
      return json(res, 200, { total: all.length, onDuty, records, today, activeChats: chats.size });
    }
    if (p === "/api/bots" && req.method === "POST") {
      const b = await readBody(req);
      if (!b.name || /[\\/:*?"<>|]/.test(b.name)) return json(res, 400, { error: "名称非法" });
      const platform = b.platform || "feishu";
      if (!channels.isSupported(platform)) return json(res, 400, { error: "该平台暂不支持: " + platform });
      const dir = path.join(ROOT, b.name);
      if (fs.existsSync(path.join(dir, "bridge.json"))) return json(res, 409, { error: "已存在" });
      fs.mkdirSync(dir, { recursive: true });
      const newCfg = { platform, role: b.role || "", department: b.department || "", soul: b.soul || DEFAULT_SOUL, appId: b.appId || "cli_填工牌AppID", appSecret: b.appSecret || "填AppSecret", codexCwd: dir, model: b.model || "", sandbox: b.sandbox || "workspace-write", allowedUsers: b.allowedUsers || [], enabledMcps: b.enabledMcps || [], enabledSkills: b.enabledSkills || [], reasoningEffort: b.reasoningEffort || "low" };
      writeCfg(b.name, newCfg);
      fs.writeFileSync(path.join(dir, "AGENTS.md"), buildAgentsMd(b.name, newCfg));
      fs.writeFileSync(path.join(dir, ".gitignore"), "bridge.json\nchat-sessions.json\nruntime.log\n");
      return json(res, 200, { ok: true, name: b.name });
    }
    const mEdit = p.match(/^\/api\/bots\/([^/]+)$/);
    if (mEdit) {
      const name = decodeURIComponent(mEdit[1]); const cfg = readCfg(name);
      if (!cfg) return json(res, 404, { error: "不存在" });
      if (req.method === "GET") return json(res, 200, { name, cfg, history: readHistory(name), status: botStatus(name) });
      if (req.method === "PATCH") { const b = await readBody(req); Object.assign(cfg, b); writeCfg(name, cfg); fs.writeFileSync(path.join(ROOT, name, "AGENTS.md"), buildAgentsMd(name, cfg)); return json(res, 200, { ok: true }); }
      if (req.method === "DELETE") { stopBot(name); fs.rmSync(path.join(ROOT, name), { recursive: true, force: true }); return json(res, 200, { ok: true }); }
    }
    const mAct = p.match(/^\/api\/bots\/([^/]+)\/(start|stop)$/);
    if (mAct && req.method === "POST") { const name = decodeURIComponent(mAct[1]); if (!readCfg(name)) return json(res, 404, { error: "不存在" }); return json(res, 200, mAct[2] === "start" ? startBot(name) : stopBot(name)); }
    const mLog = p.match(/^\/api\/bots\/([^/]+)\/log$/);
    if (mLog) { const r = procs[decodeURIComponent(mLog[1])]; return json(res, 200, { log: r ? r.log.join("").slice(-8000) : "" }); }
    const mHis = p.match(/^\/api\/bots\/([^/]+)\/history$/);
    if (mHis) return json(res, 200, { history: readHistory(decodeURIComponent(mHis[1])) });
    const mWork = p.match(/^\/api\/bots\/([^/]+)\/worklog$/);
    if (mWork) {
      const name = decodeURIComponent(mWork[1]);
      const h = readHistory(name, 100000); // 最新在前
      const byId = {}, order = [];
      for (const r of h) { const sid = r.sessionId; if (!sid) continue; if (!byId[sid]) { byId[sid] = { sessionId: sid, chatId: r.chatId, lastTs: r.ts }; order.push(sid); } }
      const logs = order.map(id => byId[id]).sort((a, b) => String(a.lastTs).localeCompare(String(b.lastTs))); // 旧→新
      for (const l of logs) { const t = engine.parseSession(l.sessionId); l.turns = (t && t.turns) || []; }
      return json(res, 200, { logs });
    }
    if (p === "/api/skills" && req.method === "GET") return json(res, 200, { skills: capabilities.scanSkills() });
    if (p === "/api/skills" && req.method === "POST") { const b = await readBody(req); try { capabilities.addSkill(b.id, b.content); return json(res, 200, { ok: true }); } catch (e) { return json(res, 400, { error: e.message }); } }
    const mSoul = p.match(/^\/api\/bots\/([^/]+)\/gen-soul$/);
    if (mSoul && req.method === "POST") { const name = decodeURIComponent(mSoul[1]); const cfg = readCfg(name); if (!cfg) return json(res, 404, { error: "不存在" });
      const prompt = "你是数字员工人格设计专家。根据岗位信息生成结构化『灵魂设定』，用中文，必须包含【身份定位】【性格语气】【工作原则】【边界红线】【输出风格】五个小标题，每节1-2句、简洁具体，只输出这五节内容。岗位：" + (cfg.role || "通用助手") + "；部门：" + (cfg.department || "未分组") + "。";
      const r = await engine.ask({ cwd: cfg.codexCwd, prompt, model: cfg.model, sandbox: "read-only", reasoningEffort: "low", ephemeral: true, timeoutMs: 60000 });
      return json(res, 200, { soul: r.answer }); }
    const mRen = p.match(/^\/api\/bots\/([^/]+)\/rename$/);
    if (mRen && req.method === "POST") { const name = decodeURIComponent(mRen[1]); const b = await readBody(req); const nn = (b.name || "").trim();
      if (!nn || /[\\/:*?"<>|]/.test(nn)) return json(res, 400, { error: "新名称非法" });
      const old = path.join(ROOT, name), nw = path.join(ROOT, nn);
      if (!fs.existsSync(old)) return json(res, 404, { error: "不存在" });
      if (fs.existsSync(nw)) return json(res, 409, { error: "名称已存在" });
      stopBot(name);
      try { fs.renameSync(old, nw); } catch (e) { return json(res, 500, { error: "改名失败（可能进程占用，请先下岗）: " + e.message }); }
      const cfg = readCfg(nn) || {}; cfg.codexCwd = nw; writeCfg(nn, cfg);
      return json(res, 200, { ok: true, name: nn }); }
    const mReset = p.match(/^\/api\/bots\/([^/]+)\/reset$/);
    if (mReset && req.method === "POST") { const name = decodeURIComponent(mReset[1]); const dir = path.join(ROOT, name);
      if (!fs.existsSync(dir)) return json(res, 404, { error: "不存在" });
      try { const st = path.join(dir, "chat-sessions.json"); if (fs.existsSync(st)) fs.writeFileSync(st, "{}"); const ib = path.join(dir, "inbox.jsonl"); if (fs.existsSync(ib)) fs.unlinkSync(ib); const hs = path.join(dir, "history.jsonl"); if (fs.existsSync(hs)) fs.unlinkSync(hs); return json(res, 200, { ok: true }); } catch (e) { return json(res, 500, { error: e.message }); } }
    const mTurn = p.match(/^\/api\/sessions\/([^/]+)\/turns$/);
    if (mTurn) return json(res, 200, engine.parseSession(decodeURIComponent(mTurn[1])));
    return json(res, 404, { error: "not found" });
  } catch (e) { return json(res, 500, { error: e.message }); }
});
function restoreAutoStart() {
  let r = 0;
  for (const name of botDirs()) { const c = readCfg(name); if (c && c.autoStart === true) { try { startBot(name); r++; console.log("[auto] 恢复上岗: " + name); } catch (e) {} } }
  if (r) console.log("[auto] 已自动恢复 " + r + " 位员工上岗");
}
server.listen(PORT, "127.0.0.1", () => { console.log(META.title + " → http://127.0.0.1:" + PORT); setTimeout(restoreAutoStart, 900); });
