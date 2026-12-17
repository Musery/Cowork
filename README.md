# 同事 Cowork · AI 数字员工编排中枢

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node.js-%E2%89%A520-green.svg)](https://nodejs.org)
[![CI](https://github.com/Musery/Cowork/actions/workflows/ci.yml/badge.svg)](https://github.com/Musery/Cowork/actions/workflows/ci.yml)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/Musery/Cowork)

把任意 IM 机器人（当前支持飞书，钉钉/企业微信可扩展）接入 Codex，形成可雇佣、可编排、可管理的 AI 数字员工团队。

> 一名数字员工 = Codex(大脑) + 大模型(智力) + IM 平台(办公场所) + 机器人应用(工牌身份)

## 目录结构
```
cowork/
├── bridge.cjs            反向桥入口（读配置→选渠道→编排）
├── gen-reverse.cjs       命令行招聘员工：node gen-reverse.cjs <名称> [职责] [平台]
├── capabilities.json     全局能力库（MCP/Skill，运行时生成，不入库）
├── package.json          仓库元信息 + 统一入口 scripts（start/dev/server/new/check/lint）
├── AGENTS.md             ★ Codex 开发 Agent 规范（先理解、不过度设计、零依赖优先）
├── ARCHITECTURE.md       架构详解
├── CONTRIBUTING.md       贡献指南 · SECURITY.md 安全披露 · CHANGELOG.md 更新记录
├── CODE_OF_CONDUCT.md    行为准则 · LICENSE MIT 许可证
├── .editorconfig / .gitattributes  编码与换行统一（跨平台 Windows↔macOS）
├── scripts/
│   ├── cowork.js         ★ 跨平台统一入口（npm run 各命令都走它）
│   └── lint.mjs          零依赖语法校验（node --check 全量）
├── .github/              开源健康配置
│   ├── workflows/ci.yml  CI：语法校验 + CLI 冒烟（Node 20/22）
│   ├── ISSUE_TEMPLATE/   Bug / 功能 / 新平台接入 模板
│   ├── pull_request_template.md · dependabot.yml
├── lib/                  核心库（平台无关）
│   ├── engine.js         AI 引擎层（Codex exec/resume/会话解析）
│   ├── store.js          持久化（会话映射/历史/收件箱）
│   ├── bot.js            编排（对话/接力/定时/失败记录）
│   ├── roster.js         花名册（同事发现）
│   ├── cron.js           定时任务 cron 匹配
│   ├── capabilities.js   能力库（MCP/Skill）
│   └── channels/         渠道（base/feishu/index）
└── admin/                桌面管理台（亮色 Web UI + 本地服务）
    ├── server.js         后端 API + 进程管理（零外部依赖）
    ├── index.html/app.js/styles.css   界面
    ├── launcher.js       桌面窗口启动（跨平台 Edge/Chrome/Chromium，无则退默认浏览器）
    ├── FeishuBotConsole.vbs / start-console.cmd   ★ Windows 双击
    ├── start-console.command  ★ macOS 双击
    └── start-console.sh       ★ Linux
```

## 安装
需要 Node.js ≥ 20（Windows / macOS / Linux 均可）。安装依赖（飞书 SDK）：
```bash
cd _runtime && npm install
```
（admin 的 package.json 含 electron 可选依赖，桌面窗口默认用系统浏览器的 Edge/Chrome 应用模式，无需 electron 也能跑。）

## 统一入口（跨平台，推荐）
所有操作都有 `npm run <命令>` 入口，Windows / macOS / Linux 行为一致（内部只调 `node`，无 shell 差异）：

```bash
npm run start                 # 启动管理台（拉起后端 + 打开浏览器窗口）
npm run server                # 仅前台启动后端（调试，日志直出）
npm run new -- 小助手 日报汇总  # 招聘数字员工（名称/职责/平台）
npm run check -- <目录>/bridge.json --check   # 运行/自检某机器人桥
npm run lint                  # 全量语法校验
```
> 也可直接 `node scripts/cowork.js <命令> [参数]`。`npm run` 传参需加 `--`（npm 约定）。

## 启动管理台
- **Windows**：双击 `admin/FeishuBotConsole.vbs`（或 `admin/start-console.cmd`）
- **macOS**：双击 `admin/start-console.command`
- **Linux**：`sh admin/start-console.sh`
- **通用命令行**：`node admin/launcher.js`

自动确保后端在线，并用系统浏览器打开独立应用窗口（http://127.0.0.1:8787；未装 Edge/Chrome 时自动退回默认浏览器标签页）。

## 添加数字员工
1. 飞书开放平台建「企业自建应用」→ 加机器人能力 → 开权限(im:message/im:chat) → 事件订阅选「长连接」并订阅 `im.message.receive_v1` → 发布版本。
2. 管理台「招聘数字员工」填名称/岗位/凭证，或直接编辑员工目录 `bridge.json`。
3. 点「上岗」，去群里 @ 它对话。

## 功能
- 团队总览、员工 CRUD、上岗/下岗（状态持久化，重启自动恢复）
- 工作记录 + 🧠 思考日志（解析 Codex 会话文件）
- 能力库：MCP 全局管理、员工按需启用（上岗自动注入 .codex/config.toml）
- Soul 人格设定 + AI 自动生成
- 群内 @ 接力协作（防循环）、发送失败可见化
- 对话式定时工作计划（AI 隐藏标记登记）

## 说明
- 员工密钥/运行数据（bridge.json、history.jsonl、chat-sessions.json、capabilities.json 等）不纳入版本库。
- 数据全文件化，整个目录可直接迁移。

## 参与贡献
欢迎 Issue 与 PR，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [SECURITY.md](SECURITY.md)。
- 🐛 报缺陷 / ✨ 提建议 / 🔌 认领新 IM 平台：见 `.github/ISSUE_TEMPLATE/`
- 新增平台的标准姿势（只改渠道层）见 [ARCHITECTURE.md](ARCHITECTURE.md)

## 给 AI / Codex 开发者
本仓库内置 [`AGENTS.md`](AGENTS.md)：约束编码 Agent **先理解再动手、贴合分层、不盲目也不过度设计、零依赖优先、安全红线**。用 Codex 在本目录工作时会自动读取，建议团队共用。

## 社区
- 行为准则：[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- 更新记录：[CHANGELOG.md](CHANGELOG.md)

## 许可证
[MIT](LICENSE) © 2026 Musery
