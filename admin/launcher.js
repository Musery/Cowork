// 桌面启动器：确保后端在线 -> 用系统浏览器「应用窗口模式」打开（跨平台 Edge/Chrome/Chromium，无则退回默认浏览器）
const http = require("http");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { spawn, spawnSync } = require("node:child_process");
const PORT = 8787, URL = "http://127.0.0.1:" + PORT;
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
// 查找支持 --app 模式的 Chromium 系浏览器可执行文件；找不到返回 null。
function findAppBrowser() {
  const plat = process.platform;
  if (plat === "win32") {
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const pf64 = process.env.ProgramFiles || "C:\\Program Files";
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    const cands = [
      path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(pf64, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(pf64, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(local, "Google", "Chrome", "Application", "chrome.exe"),
    ];
    return cands.find(c => fs.existsSync(c)) || null;
  }
  if (plat === "darwin") {
    const cands = [
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];
    return cands.find(c => fs.existsSync(c)) || null;
  }
  // Linux 及其它：在 PATH 中按名查找
  for (const name of ["microsoft-edge", "microsoft-edge-stable", "google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    try { const r = spawnSync("which", [name], { encoding: "utf8" }); if (r.status === 0 && r.stdout.trim()) return r.stdout.trim(); } catch {}
  }
  return null;
}
// 退回：用系统默认浏览器打开普通标签页。
function openInDefaultBrowser(target) {
  const cmd = process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", target] : [target];
  try { const c = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }); c.unref(); } catch (e) { console.log("⚠ 无法自动打开浏览器，请手动访问 " + target + "（" + e.message + "）"); }
}
function openWindow() {
  const target = URL + (process.env.ADMIN_HASH ? "#" + encodeURIComponent(process.env.ADMIN_HASH) : "");
  const browser = findAppBrowser();
  if (browser) {
    console.log("应用窗口模式打开：" + browser);
    const args = ["--app=" + target, "--user-data-dir=" + PROFILE, "--window-size=1240,860", "--no-first-run", "--no-default-browser-check", "--disable-features=Translate"];
    const c = spawn(browser, args, { detached: true, stdio: "ignore", windowsHide: false }); c.unref();
  } else {
    console.log("未找到 Edge/Chrome，使用系统默认浏览器打开");
    openInDefaultBrowser(target);
  }
}
(async () => { await ensureServer(); openWindow(); setTimeout(() => process.exit(0), 1200); })();
