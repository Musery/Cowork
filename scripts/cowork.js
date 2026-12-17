#!/usr/bin/env node
// 跨平台统一入口：一条命令在 Windows/macOS/Linux 行为一致（内部只调用 node，无 shell 语法差异）。
// 用法: node scripts/cowork.js <命令> [参数...]   或   npm run <命令> [-- 参数...]
const path = require("path");
const { spawnSync } = require("node:child_process");
const ROOT = path.join(__dirname, "..");
const NODE = process.execPath;

function run(script, args) {
  const r = spawnSync(NODE, [path.join(ROOT, script), ...(args || [])], { cwd: ROOT, stdio: "inherit" });
  if (r.error) { console.error("[cowork] 执行失败: " + r.error.message); process.exit(1); }
  process.exit(r.status == null ? 1 : r.status);
}

const HELP = [
  "Cowork 统一入口（跨平台）",
  "用法: npm run <命令> [参数]   或   node scripts/cowork.js <命令> [参数...]",
  "",
  "命令:",
  "  start                    启动管理台（自动拉起后端 + 打开浏览器应用窗口）",
  "  server                   仅前台启动后端服务（调试用，日志直出）",
  "  new <名称> [职责] [平台]  招聘数字员工（生成 bridge.json 目录）",
  "  check <bridge.json> [--check]  运行 / 自检某个机器人桥",
  "  lint                     全量语法校验（node --check）",
  "  help                     显示本帮助",
].join("\n");

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case "start": run("admin/launcher.js"); break;
  case "server": run("admin/server.js"); break;
  case "new": run("gen-reverse.cjs", rest); break;
  case "check": run("bridge.cjs", rest); break;
  case "lint": run("scripts/lint.mjs"); break;
  case undefined: case "help": case "-h": case "--help": console.log(HELP); break;
  default: console.error("未知命令: " + cmd + "\n"); console.log(HELP); process.exit(1);
}
