// 桌面启动器：确保后端在线 -> 用 Edge 应用窗口模式打开（独立窗口/独立图标/无地址栏）
const http = require("http");
const path = require("path");
const { spawn } = require("node:child_process");
const PORT = 8787, URL = "http://127.0.0.1:" + PORT;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const fs = require("fs");
const PROFILE = path.join(__dirname, "edge-profile");
const NODE = process.execPath;

function serverUp() {
  return new Promise(res => {
    const r = http.get(URL + "/api/bots", x => { x.resume(); res(x.statusCode === 200); });
    r.on("error", () => res(false)); r.setTimeout(1500, () => { r.destroy(); res(false); });
  });
}
async function ensureServer() {
  if (await serverUp()) return console.log("后端已在线");
  console.log("正在启动后端服务...");
  const c = spawn(NODE, ["server.js"], { cwd: __dirname, detached: true, stdio: "ignore", windowsHide: true });
  c.unref();
  for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, 400)); if (await serverUp()) return console.log("后端就绪"); }
  console.log("⚠ 后端启动超时，请查看 admin 目录日志");
}
function openWindow() {
  console.log("打开应用窗口...");
  const target = URL + (process.env.ADMIN_HASH ? "#" + encodeURIComponent(process.env.ADMIN_HASH) : "");
  const args = ["--app=" + target, "--user-data-dir=" + PROFILE, "--window-size=1240,860", "--no-first-run", "--no-default-browser-check", "--disable-features=Translate"];
  const c = spawn(EDGE, args, { detached: true, stdio: "ignore", windowsHide: false });
  c.unref();
}
(async () => { await ensureServer(); openWindow(); setTimeout(() => process.exit(0), 1200); })();
