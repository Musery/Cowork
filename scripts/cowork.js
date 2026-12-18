#!/usr/bin/env node
// 跨平台统一入口：start/server/dev/build/new/check/lint。内部只调 node/npm，行为在 Win/mac/Linux 一致。
const path = require("path"), fs = require("fs"), os = require("os"), http = require("http");
const { spawn, spawnSync } = require("node:child_process");
const ROOT = path.join(__dirname, "..");
const NODE = process.execPath;
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const PORT = process.env.PORT || 8787;
const URL = "http://127.0.0.1:" + PORT;
const DIST = path.join(ROOT, "web", "dist");
const PROFILE = path.join(ROOT, ".cowork-profile");

const npmRun = (script, cwd) => { const r = spawnSync(NPM, ["run", script], { cwd, stdio: "inherit" }); process.exit(r.status == null ? 1 : r.status); };
const nodeRun = (script, args = [], cwd = ROOT) => { const r = spawnSync(NODE, [script, ...args], { cwd, stdio: "inherit" }); process.exit(r.status == null ? 1 : r.status); };

function serverUp() {
  return new Promise(res => { const r = http.get(URL + "/api/meta", x => { x.resume(); res(x.statusCode === 200); }); r.on("error", () => res(false)); r.setTimeout(1200, () => { r.destroy(); res(false); }); });
}
function killServer() {
  if (process.platform === "win32") {
    // 仅杀占用本端口的监听进程（精确，避免 taskkill /IM node.exe 误杀其它 node）
    const r = spawnSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8" });
    const pids = new Set();
    for (const line of String(r.stdout || "").split("\n")) {
      if (line.includes(":" + PORT + " ") && /LISTENING/i.test(line)) { const m = line.trim().match(/(\d+)\s*$/); if (m && m[1] && m[1] !== String(process.pid)) pids.add(m[1]); }
    }
    for (const pid of pids) spawnSync("taskkill", ["/F", "/PID", pid], { stdio: "ignore" });
    return pids.size;
  }
  const r = spawnSync("pkill", ["-f", "server/index.js"]);
  return r.status === 0;
}
async function waitDown(maxMs) { const t0 = Date.now(); while (Date.now() - t0 < (maxMs || 3000)) { if (!(await serverUp())) return true; await new Promise(r => setTimeout(r, 200)); } return !(await serverUp()); }
function findAppBrowser() {
  const plat = process.platform;
  if (plat === "win32") {
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", pf64 = process.env.ProgramFiles || "C:\\Program Files", local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return [path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(pf64, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(pf64, "Google", "Chrome", "Application", "chrome.exe"), path.join(local, "Google", "Chrome", "Application", "chrome.exe")].find(c => fs.existsSync(c)) || null;
  }
  if (plat === "darwin") return ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].find(c => fs.existsSync(c)) || null;
  for (const n of ["microsoft-edge", "google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) { try { const r = spawnSync("which", [n], { encoding: "utf8" }); if (r.status === 0 && r.stdout.trim()) return r.stdout.trim(); } catch {} }
  return null;
}
function openBrowser() {
  const b = findAppBrowser();
  if (b) { const c = spawn(b, ["--app=" + URL, "--user-data-dir=" + PROFILE, "--window-size=1280,880", "--no-first-run", "--no-default-browser-check"], { detached: true, stdio: "ignore" }); c.unref(); }
  else { const cmd = process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open"; const args = process.platform === "win32" ? ["/c", "start", "", URL] : [URL]; try { const c = spawn(cmd, args, { detached: true, stdio: "ignore" }); c.unref(); } catch {} }
}
async function start() {
  if (await serverUp()) { console.log("检测到运行中的服务，先关闭旧进程…"); killServer(); await waitDown(); }
  if (!fs.existsSync(path.join(DIST, "index.html"))) { console.log("首次运行：构建前端…"); const r = spawnSync(NPM, ["run", "build"], { cwd: path.join(ROOT, "web"), stdio: "inherit" }); if (r.status) { console.error("前端构建失败"); process.exit(1); } }
  if (!(await serverUp())) {
    const c = spawn(NODE, [path.join(ROOT, "server", "index.js")], { cwd: ROOT, detached: true, stdio: "ignore", windowsHide: true }); c.unref();
    for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, 400)); if (await serverUp()) break; }
  }
  console.log("管理台 → " + URL); openBrowser(); setTimeout(() => process.exit(0), 1200);
}
async function stop() {
  const had = killServer();
  console.log(had ? "已停止后端" : "未发现运行中的后端");
}

const HELP = ["Cowork 统一入口（跨平台）", "", "  start   构建(首次) + 启动后端 + 打开管理台窗口", "  stop    停止后端", "  server  前台运行后端（调试）", "  dev     前端开发服务器（Vite，热更新，配合 server 使用）", "  build   构建前端到 web/dist", "  new <名称> [职责] [平台]   招聘数字员工", "  check <bridge.json> [--check]  运行/自检机器人桥", "  lint    全量语法校验"].join("\n");
const [cmd, ...rest] = process.argv.slice(2);
(async () => {
  switch (cmd) {
    case "start": await start(); break;
    case "stop": await stop(); break;
    case "server": nodeRun(path.join("server", "index.js")); break;
    case "dev": { const r = spawnSync(NPM, ["run", "dev"], { cwd: path.join(ROOT, "web"), stdio: "inherit" }); process.exit(r.status == null ? 1 : r.status); }
    case "build": { const r = spawnSync(NPM, ["run", "build"], { cwd: path.join(ROOT, "web"), stdio: "inherit" }); process.exit(r.status == null ? 1 : r.status); }
    case "new": nodeRun(path.join("gen-reverse.cjs"), rest); break;
    case "check": nodeRun(path.join("bridge.cjs"), rest); break;
    case "lint": nodeRun(path.join("scripts", "lint.mjs")); break;
    default: console.log(HELP);
  }
})();
