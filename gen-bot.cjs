// 用法: node gen-bot.cjs <机器人目录名>
const fs = require("fs");
const path = require("path");
const os = require("os");

const ROOT = __dirname;
const RUNTIME = path.join(ROOT, "_runtime");
const CLI = path.join(RUNTIME, "node_modules", "@larksuiteoapi", "lark-mcp", "dist", "cli.js");
const NODE = process.execPath;

const name = process.argv[2];
if (!name || !fs.existsSync(CLI)) {
  console.error("参数缺失或 runtime 未就绪");
  process.exit(1);
}
const dir = path.join(ROOT, name);
fs.mkdirSync(path.join(dir, ".codex"), { recursive: true });

// 1. 飞书凭证（待填写）—— 每个机器人一份，互不干扰
const cfgPath = path.join(dir, "lark.config.json");
if (!fs.existsSync(cfgPath)) {
  fs.writeFileSync(cfgPath, JSON.stringify({
    appId: "cli_在这里填你的AppID",
    appSecret: "在这里填你的AppSecret",
    language: "zh",
    tokenMode: "auto",
    tools: "preset.default"
  }, null, 2));
  try {
    if (process.platform === "win32") {
      new (require("child_process").spawnSync)("powershell", ["-NoProfile","-Command",
        `$a=Get-Acl '${cfgPath}'; $a.SetAccessRuleProtection($true,$false); $a.Access.Clear(); $a.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([System.Security.Principal.WindowsIdentity]::GetCurrent().Name,'FullControl','Allow'))); Set-Acl '${cfgPath}' $a`
      ]);
    } else {
      fs.chmodSync(cfgPath, 0o600); // 类 Unix：仅属主可读写，保护凭证
    }
  } catch (e) {}
}

// 2. 项目级 Codex 配置
fs.writeFileSync(path.join(dir, ".codex", "config.toml"),
`# 本目录下新建的 Codex 对话 = 只连「${name}」这一个飞书机器人
[mcp_servers.feishu]
command = "${NODE.replace(/\\/g, "\\\\")}"
args = [
  "${CLI.replace(/\\/g, "\\\\")}",
  "mcp",
  "--config",
  "${cfgPath.replace(/\\/g, "\\\\")}",
]

# 想让不同机器人用不同模型/推理强度，在这里加：
# model = "qwen3.8-max"
# model_reasoning_effort = "high"
`);

// 3. AGENTS.md：给这个对话定人设/职责
fs.writeFileSync(path.join(dir, "AGENTS.md"),
`# ${name}

本对话唯一对接的飞书机器人：**${name}**（凭证见 \`lark.config.json\`）。

## 硬约束
- 只允许调用本对话加载的 \`feishu\` MCP 服务，不得猜测或引用其他机器人的凭证。
- 发消息前确认目标会话/接收人；对**群发、外部联系人、删除类**操作必须先向我确认。
- 涉及飞书 API 报错（权限不足 / token 失效）时，先报出错误码和我的待办，不要静默重试。

## 职责
- （在这里写这个机器人负责什么，例如：每天 9:00 汇总多维表格数据并发到指定群）
`);

// 4. 说明
fs.writeFileSync(path.join(dir, "README.md"),
`# ${name}

接入步骤：
1. 打开 [飞书开放平台](https://open.feishu.cn/app) → 新建企业自建应用（或选已有的）
2. 「凭证与基础信息」里复制 **App ID** / **App Secret**
3. 粘贴进本目录 \`lark.config.json\`
4. 「权限管理」按需开通，例如：
   - \`im:message\` 发消息 / \`im:chat\` 读群信息
   - \`bitable:app\` 多维表格 / \`docx:document\` 云文档
   - \`contact:user.base:readonly\` 通讯录
5. 应用**创建版本并发布**（权限变更也要发版才生效）
6. 在飞书里把这个机器人**拉进目标群**或允许单聊
7. 在 Codex 里新建对话，项目/目录选到本文件夹 → 即可对话调用

自检命令（在本目录执行）：
\`\`\`bash
node "${CLI}" mcp --config "${cfgPath}"
\`\`\`
看到 stdio 服务静默挂住不报错 = 启动正常（Ctrl+C 退出）。
`);

console.log("created: " + dir);
