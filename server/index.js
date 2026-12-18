// Cowork 管理台后端（Express）：机器人 CRUD + 进程管理 + 历史/工作日志 + 能力库 + 托管前端 SPA。
// 复用平台无关核心 lib/，桥接子进程仍是 bridge.cjs。
const express = require("express");
const path = require("path");
const fs = require("fs");
const { spawn } = require("node:child_process");
const engine = require("../lib/engine");
const channels = require("../lib/channels");
const capabilities = require("../lib/capabilities");
const { listEmployees } = require("../lib/roster");

const ROOT = path.join(__dirname, "..");
const BRIDGE = path.join(ROOT, "bridge.cjs");
const NODE = process.execPath;
const PORT = process.env.PORT || 8787;
const DIST = path.join(ROOT, "web", "dist");

const META = {
  name: "同事", en: "Cowork",
  title: "同事 Cowork · AI 数字员工中枢",
  tagline: "雇佣 · 编排 · 管理你的 AI 数字员工团队",
  engine: "Codex",
  platforms: channels.platforms(),
};

const procs = {};
function botDirs() {
  const out = [];
  for (const e of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!e.isDirectory() || ["admin", "lib", "_runtime", "server", "web", "node_modules", "_probe", "_archive"].includes(e.name) || e.name.startsWith(".")) continue;
    if (fs.existsSync(path.join(ROOT, e.name, "bridge.json"))) out.push(e.name);
  }
  return out;
}
const readCfg = n => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, n, "bridge.json"), "utf-8")); } catch { return null; } };
const writeCfg = (n, cfg) => fs.writeFileSync(path.join(ROOT, n, "bridge.json"), JSON.stringify(cfg, null, 2) + "\n");

const DEFAULT_SOUL = "严谨务实、简洁直接：先给结论再给依据；不臆测数据，不确定就明确说不确定；主动确认关键前提；涉及删除、外发、群发等不可逆操作前先请示。";
function buildAgentsMd(name, cfg) {
  const peers = listEmployees().filter(e => e.name !== name).map(e => e.name);
  const peerLine = peers.length ? ("你的同事有：" + peers.join("、") + "。") : "（当前团队暂无其他同事）";
  const skillHint = (cfg.enabledSkills && cfg.enabledSkills.length) ? ("\n\n## 建议技能\n优先使用这些技能完成任务：" + cfg.enabledSkills.join("、") + "。") : "";
  const schedNote = "\n\n## 定时任务能力\n当用户希望你定期/定时做某事（如\"每天9点提醒我…\"、\"每周一汇总…\"），在回复末尾另起一行附加登记标记（用户看不到，系统会自动登记）：\n[[SCHEDULE name=\"任务名\" cron=\"分 时 日 月 周\" prompt=\"到点执行的指令\"]]\ncron 例：每天9点=0 9 * * *，工作日9点=0 9 * * 1-5，每小时=0 * * * *，每周一9点=0 9 * * 1。登记后简短告知已设置即可，不要复述标记。";
  const collab = "\n\n## 协作规范\n- 你与其他数字员工同处一个群。" + peerLine + "\n- **优先独立完成任务**：能自己查、自己算、自己交付的，绝不轻易 @ 其他同事；@ 同事是最后手段，不是默认动作。\n- **确需协助先请示老板**：若确实需要其他同事配合，在回复里写 @同事名 即可；系统会自动向老板发起确认，老板回复「同意」后才会真正转达给该同事，未经老板同意不会打扰对方。因此不要动辄 @ 同事，优先自己完成。\n- **禁止无谓往返**：与同事的对话若只是寒暄、致谢、确认收到或道别（如\"收到\"\"谢谢\"\"拜拜\"\"不客气\"），直接结束，不要再 @ 对方，避免循环沟通。\n- 严禁绕过群、私下用 Codex/工具直接联系其他员工或向其它会话发消息。\n- 你只处理「当前会话被 @ 或无 @ 的群消息」，回复只发回当前会话。";
  return "# " + name + "\n\n## 岗位\n" + (cfg.role || "（未设岗位）") + "\n\n## 灵魂设定 Soul\n" + (cfg.soul || DEFAULT_SOUL) + "\n\n## 工作约束\n- 删除 / 外发 / 群发 / 不可逆操作前先确认。\n- 输出面向 IM：简洁、纯文本为主。\n- 不臆测、不编造；不确定就说明。" + collab + skillHint + schedNote + "\n";
}
function readHistory(name, limit = 200) {
  const f = path.join(ROOT, name, "history.jsonl");
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).slice(-limit).reverse().map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function historyStats(name) {
  const f = path.join(ROOT, name, "history.jsonl");
  if (!fs.existsSync(f)) return { count: 0, lastTs: null };
  let count = 0, lastLine = "";
  for (const line of fs.readFileSync(f, "utf8").split("\n")) { if (line) { count++; lastLine = line; } }
  let lastTs = null; try { lastTs = JSON.parse(lastLine).ts || null; } catch {}
  return { count, lastTs };
}
const dashCache = new Map(); // name -> { mtime, ymd, count, today, chats:Set } 按文件 mtime 增量缓存
function botHistoryAgg(name) {
  const f = path.join(ROOT, name, "history.jsonl");
  let mtime = 0; try { mtime = fs.statSync(f).mtimeMs; } catch { return { count: 0, today: 0, chats: new Set() }; }
  const ymd = new Date().toISOString().slice(0, 10);
  const c = dashCache.get(name);
  if (c && c.mtime === mtime && c.ymd === ymd) return c; // 文件未变且同一天 → 复用
  let count = 0, today = 0; const chats = new Set();
  for (const line of fs.readFileSync(f, "utf8").split("\n")) { if (!line) continue; let r; try { r = JSON.parse(line); } catch { continue; } count++; if (r.chatId) chats.add(r.chatId); if (String(r.ts || "").slice(0, 10) === ymd) today++; }
  const agg = { mtime, ymd, count, today, chats }; dashCache.set(name, agg); return agg;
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

const app = express();
app.use(express.json({ limit: "2mb" }));

app.get("/api/meta", (_req, res) => res.json(META));
app.get("/api/capabilities", (_req, res) => res.json(capabilities.load()));
app.put("/api/capabilities", (req, res) => { capabilities.save({ mcps: req.body.mcps || [], skills: req.body.skills || [] }); res.json({ ok: true }); });

// MCP OAuth 2.1：发起授权。codex mcp login 会拉起浏览器，令牌存钥匙串后自动刷新。
function mcpCwdFor(id) {
  for (const name of botDirs()) { const c = readCfg(name); if (c && (c.enabledMcps || []).includes(id)) return c.codexCwd || path.join(ROOT, name); }
  return ROOT;
}
app.post("/api/capabilities/:id/oauth", (req, res) => {
  const id = req.params.id; const m = capabilities.get(id);
  if (!m) return res.status(404).json({ error: "MCP 不存在" });
  if (!m.url) return res.status(400).json({ error: "仅远程 URL 型 MCP 支持 OAuth" });
  const cwd = mcpCwdFor(id);
  // codex mcp login 只认全局 ~/.codex/config.toml；本项目 server 是项目级配置，
  // 故用 -c 内联覆盖把 url/auth 直接喂给它，login 才能定位到该 server 并拉起浏览器。
  const ov = ["-c", `mcp_servers.${id}.url=${JSON.stringify(m.url)}`, "-c", `mcp_servers.${id}.auth=${JSON.stringify(m.auth || "oauth")}`];
  const child = spawn(NODE, [engine.CXJS, "mcp", "login", id, ...ov], { cwd, detached: process.platform !== "win32", windowsHide: true });
  let out = ""; child.stdout.on("data", d => out += d); child.stderr.on("data", d => out += d); child.on("error", () => {});
  const timer = setTimeout(() => { engine.killTree(child.pid); if (!res.headersSent) res.status(504).json({ error: "OAuth 进程无响应，请检查网络或该服务是否支持 OAuth" }); }, 12000);
  child.on("exit", code => { clearTimeout(timer); if (res.headersSent) return;
    if (code === 0) res.json({ ok: true, msg: "已发起 OAuth 授权，请在弹出的浏览器中完成登录" });
    else res.status(502).json({ error: "OAuth 启动失败：" + ((out.trim().split("\n").pop() || ("exit " + code)).slice(0, 200)) });
  });
});


app.get("/api/bots", (_req, res) => {
  const list = botDirs().map(name => {
    const c = readCfg(name) || {}; const st = botStatus(name);
    const plat = c.platform || "feishu"; const pl = META.platforms.find(x => x.id === plat) || { label: plat };
    const hs = historyStats(name);
    return { name, role: c.role || "", department: c.department || "", platform: plat, platformLabel: pl.label, appId: c.appId, model: c.model || "", sandbox: c.sandbox || "workspace-write", allowedCount: (c.allowedUsers || c.allowedOpenIds || []).length, configured: !!(c.appId && String(c.appId).startsWith("cli_") && !String(c.appId).includes("填")), running: st.running, pid: st.pid, uptime: st.uptime || 0, workload: hs.count, lastActive: hs.lastTs, enabledMcps: c.enabledMcps || [], reasoningEffort: c.reasoningEffort || "low" };
  });
  res.json({ bots: list, root: ROOT });
});
// 轻量状态映射（不读历史），供前端高频轮询同步在岗状态
app.get("/api/status", (_req, res) => {
  const out = {};
  for (const name of botDirs()) { const st = botStatus(name); out[name] = { running: st.running, pid: st.pid }; }
  res.json(out);
});
app.get("/api/dashboard", (_req, res) => {
  const all = botDirs(); let records = 0, today = 0; const chats = new Set();
  for (const nm of all) { const a = botHistoryAgg(nm); records += a.count; today += a.today; for (const cid of a.chats) chats.add(cid); }
  const onDuty = all.filter(nm => procs[nm] && procs[nm].status === "running").length;
  res.json({ total: all.length, onDuty, records, today, activeChats: chats.size });
});
app.post("/api/bots", (req, res) => {
  const b = req.body || {};
  if (!b.name || /[\\/:*?"<>|]/.test(b.name)) return res.status(400).json({ error: "名称非法" });
  const platform = b.platform || "feishu";
  if (!channels.isSupported(platform)) return res.status(400).json({ error: "该平台暂不支持: " + platform });
  const dir = path.join(ROOT, b.name);
  if (fs.existsSync(path.join(dir, "bridge.json"))) return res.status(409).json({ error: "已存在" });
  fs.mkdirSync(dir, { recursive: true });
  const newCfg = { platform, role: b.role || "", department: b.department || "", soul: b.soul || DEFAULT_SOUL, appId: b.appId || "cli_填工牌AppID", appSecret: b.appSecret || "填AppSecret", codexCwd: dir, model: b.model || "", sandbox: b.sandbox || "workspace-write", allowedUsers: b.allowedUsers || [], enabledMcps: b.enabledMcps || [], reasoningEffort: b.reasoningEffort || "low", schedules: [] };
  writeCfg(b.name, newCfg);
  fs.writeFileSync(path.join(dir, "AGENTS.md"), buildAgentsMd(b.name, newCfg));
  fs.writeFileSync(path.join(dir, ".gitignore"), "bridge.json\nchat-sessions.json\nruntime.log\n");
  res.json({ ok: true, name: b.name });
});
app.get("/api/bots/:name", (req, res) => {
  const name = req.params.name; const cfg = readCfg(name);
  if (!cfg) return res.status(404).json({ error: "不存在" });
  res.json({ name, cfg, history: readHistory(name), status: botStatus(name) });
});
app.patch("/api/bots/:name", (req, res) => {
  const name = req.params.name; const cfg = readCfg(name); if (!cfg) return res.status(404).json({ error: "不存在" });
  Object.assign(cfg, req.body || {}); writeCfg(name, cfg);
  fs.writeFileSync(path.join(ROOT, name, "AGENTS.md"), buildAgentsMd(name, cfg));
  res.json({ ok: true });
});
app.delete("/api/bots/:name", (req, res) => {
  const name = req.params.name; stopBot(name);
  fs.rmSync(path.join(ROOT, name), { recursive: true, force: true });
  res.json({ ok: true });
});
app.post("/api/bots/:name/:action(start|stop)", (req, res) => {
  const name = req.params.name; if (!readCfg(name)) return res.status(404).json({ error: "不存在" });
  res.json(req.params.action === "start" ? startBot(name) : stopBot(name));
});
app.get("/api/bots/:name/log", (req, res) => { const r = procs[req.params.name]; res.json({ log: r ? r.log.join("").slice(-8000) : "" }); });
app.get("/api/bots/:name/history", (req, res) => res.json({ history: readHistory(req.params.name) }));
app.get("/api/bots/:name/worklog", (req, res) => {
  const name = req.params.name; const h = readHistory(name, 100000);
  const byId = {}, order = [];
  for (const r of h) { const sid = r.sessionId; if (!sid) continue; if (!byId[sid]) { byId[sid] = { sessionId: sid, chatId: r.chatId, lastTs: r.ts }; order.push(sid); } }
  const logs = order.map(id => byId[id]).sort((a, b) => String(a.lastTs).localeCompare(String(b.lastTs)));
  for (const l of logs) { const t = engine.parseSession(l.sessionId); l.turns = (t && t.turns) || []; }
  res.json({ logs });
});
app.post("/api/bots/:name/gen-soul", async (req, res) => {
  const name = req.params.name; const cfg = readCfg(name); if (!cfg) return res.status(404).json({ error: "不存在" });
  const prompt = "你是数字员工人格设计专家。根据岗位信息生成结构化『灵魂设定』，用中文，必须包含【身份定位】【性格语气】【工作原则】【边界红线】【输出风格】五个小标题，每节1-2句、简洁具体，只输出这五节内容。岗位：" + (cfg.role || "通用助手") + "；部门：" + (cfg.department || "未分组") + "。";
  try { const r = await engine.ask({ cwd: cfg.codexCwd, prompt, model: cfg.model, sandbox: "read-only", reasoningEffort: "low", ephemeral: true, timeoutMs: 60000 }); res.json({ soul: r.answer }); }
  catch (e) { res.status(500).json({ error: "生成失败: " + e.message }); }
});
app.post("/api/bots/:name/rename", (req, res) => {
  const name = req.params.name; const nn = (req.body.name || "").trim();
  if (!nn || /[\\/:*?"<>|]/.test(nn)) return res.status(400).json({ error: "新名称非法" });
  const old = path.join(ROOT, name), nw = path.join(ROOT, nn);
  if (!fs.existsSync(old)) return res.status(404).json({ error: "不存在" });
  if (fs.existsSync(nw)) return res.status(409).json({ error: "名称已存在" });
  stopBot(name);
  try { fs.renameSync(old, nw); } catch (e) { return res.status(500).json({ error: "改名失败（可能进程占用，请先下岗）: " + e.message }); }
  const cfg = readCfg(nn) || {}; cfg.codexCwd = nw; writeCfg(nn, cfg);
  res.json({ ok: true, name: nn });
});
app.post("/api/bots/:name/reset", (req, res) => {
  const dir = path.join(ROOT, req.params.name); if (!fs.existsSync(dir)) return res.status(404).json({ error: "不存在" });
  try {
    const st = path.join(dir, "chat-sessions.json"); if (fs.existsSync(st)) fs.writeFileSync(st, "{}");
    const ib = path.join(dir, "inbox.jsonl"); if (fs.existsSync(ib)) fs.unlinkSync(ib);
    const hs = path.join(dir, "history.jsonl"); if (fs.existsSync(hs)) fs.unlinkSync(hs);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get("/api/skills", (_req, res) => res.json({ skills: capabilities.scanSkills() }));
app.post("/api/skills", (req, res) => { try { capabilities.addSkill(req.body.id, req.body.content); res.json({ ok: true }); } catch (e) { res.status(400).json({ error: e.message }); } });
app.get("/api/sessions/:sid/turns", (req, res) => res.json(engine.parseSession(req.params.sid)));

// 统一错误处理：任何路由抛错都返回 JSON，而非崩溃/HTML
app.use((err, _req, res, _next) => { console.error("[api error]", err && err.stack || err); res.status(500).json({ error: (err && err.message) || "服务器内部错误" }); });

// 托管前端 SPA（构建产物）
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(DIST, "index.html")));
}

function restoreAutoStart() {
  let r = 0;
  for (const name of botDirs()) { const c = readCfg(name); if (c && c.autoStart === true) { try { startBot(name); r++; console.log("[auto] 恢复上岗: " + name); } catch (e) {} } }
  if (r) console.log("[auto] 已自动恢复 " + r + " 位员工上岗");
}
app.listen(PORT, "127.0.0.1", () => { console.log(META.title + " → http://127.0.0.1:" + PORT); setTimeout(restoreAutoStart, 900); });
