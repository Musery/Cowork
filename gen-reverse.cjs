// 命令行生成机器人（与 lib 架构一致）：node gen-reverse.cjs <名称> [职责] [平台=feishu]
const fs = require("fs"), path = require("path");
const channels = require("./lib/channels");
const ROOT = __dirname;
const [name, duty, platformArg] = process.argv.slice(2);
const platform = platformArg || "feishu";
if (!name) { console.error("用法: node gen-reverse.cjs <名称> [职责] [平台]"); process.exit(1); }
if (/[\\/:*?"<>|]/.test(name)) { console.error("名称含非法字符"); process.exit(1); }
if (!channels.isSupported(platform)) { console.error("平台暂不支持: " + platform + "（可选: " + Object.keys(channels.registry).join(", ") + "）"); process.exit(1); }
const dir = path.join(ROOT, name);
if (fs.existsSync(path.join(dir, "bridge.json"))) { console.error("已存在: " + name); process.exit(1); }
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "bridge.json"), JSON.stringify({ platform, role: duty || "", department: "", appId: "cli_填工牌AppID", appSecret: "填AppSecret", codexCwd: dir, model: "", sandbox: "workspace-write", allowedUsers: [] }, null, 2) + "\n");
fs.writeFileSync(path.join(dir, "AGENTS.md"), "# " + name + "\n\n" + (duty || "（职责）") + "\n\n约束: 本目录不放平台 MCP; 删除/外发/群发前先确认; 输出面向 IM, 简洁纯文本。\n");
fs.writeFileSync(path.join(dir, ".gitignore"), "bridge.json\nchat-sessions.json\nruntime.log\n");
console.log("已生成: " + dir + "  (平台=" + platform + ")");
