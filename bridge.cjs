// 机器人桥接入口（薄）：读配置 → 选渠道 → 交给平台无关的编排层。
// 用法: node bridge.cjs <bot目录/bridge.json> [--check]
const fs = require("fs"), path = require("path");
const { createBot } = require("./lib/bot");
const channels = require("./lib/channels");

const cfgPath = process.argv[2];
if (!cfgPath) { console.error("用法: node bridge.cjs <bridge.json> [--check]"); process.exit(1); }
if (!fs.existsSync(cfgPath)) { console.error("[bridge] 找不到配置文件: " + cfgPath); process.exit(1); }
let CFG; try { CFG = JSON.parse(fs.readFileSync(cfgPath, "utf-8")); } catch (e) { console.error("[bridge] 配置解析失败(" + path.basename(cfgPath) + "): " + e.message); process.exit(1); }
const botDir = path.dirname(path.resolve(cfgPath));
const platform = CFG.platform || "feishu";

(async () => {
  const engine = require("./lib/engine");
  const Cls = channels.registry[platform];

  // 依赖自检：引擎 + 渠道，不连平台
  if (process.argv[3] === "--check") {
    const chk = Cls ? await Cls.check(CFG) : { ok: false, msg: "平台未实现" };
    console.log(JSON.stringify({ platform, supported: channels.isSupported(platform), engine: fs.existsSync(engine.CXJS) ? "ok" : "codex.js MISSING", channelCheck: chk }));
    return process.exit(0);
  }
  if (!channels.isSupported(platform)) { console.error("暂不支持平台: " + platform); process.exit(1); }
  if (!CFG.codexCwd || !fs.existsSync(CFG.codexCwd)) { console.log("[bridge] codexCwd 无效，回退到配置目录"); CFG.codexCwd = botDir; }

  const chk = await Cls.check(CFG);
  if (!chk.ok) { console.error("[" + platform + "] 依赖检查未通过: " + chk.msg); process.exit(1); }
  const channel = new Cls(CFG);
  const bot = createBot({ channel, cfg: CFG, storeDir: botDir, myName: path.basename(botDir) });
  bot.start();
  bot.startRelay();
  bot.startScheduler();
  console.log("[bridge] 已启动 " + path.basename(botDir) + " | 平台=" + Cls.label + " | 工作目录=" + CFG.codexCwd + " | 白名单=" + ((CFG.allowedUsers || CFG.allowedOpenIds || []).length || 0) + "人(0=拒绝所有)");
})();
