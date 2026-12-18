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
├── gen-reverse.cjs       命令行招聘：node gen-reverse.cjs <名称> [职责] [平台]
├── package.json          仓库元信息 + 统一入口 scripts
├── AGENTS.md             ★ Codex 开发 Agent 规范
├── ARCHITECTURE.md       架构详解
├── scripts/
│   ├── cowork.js         ★ 跨平台统一入口（start/stop/dev/build/server/new/check/lint）
│   └── lint.mjs          零依赖语法校验
├── lib/                  核心运行时（平台无关 · 零依赖）
│   ├── engine.js store.js bot.js roster.js cron.js capabilities.js
│   └── channels/         base / feishu / index
├── server/               管理台后端（Express · 复用 lib · 托管 web/dist）
├── web/                  管理台前端（React + TypeScript + Vite + Ant Design）
│   └── src/              App / pages / components / api / types
├── launch/               双击启动器：Cowork.vbs / Cowork.command / start-cowork.cmd / .sh
└── _runtime/             飞书 SDK 运行时依赖
```

## 安装
需要 Node.js ≥ 20。安装三处依赖：
```bash
cd _runtime && npm install      # 飞书 SDK（机器人运行时）
cd ../server  && npm install    # 后端 Express
cd ../web     && npm install    # 前端 React / antd / Vite
```

## 统一入口（跨平台，推荐）
在仓库根目录执行，Windows / macOS / Linux 行为一致：
```bash
npm run start    # 首次自动构建前端 + 起后端 + 打开管理台窗口
npm run dev      # 前端热更新开发（另开一个终端跑 npm run server）
npm run server   # 仅前台运行后端 Express
npm run build    # 构建前端到 web/dist
npm run stop     # 停止后端
npm run new -- 小助手 日报汇总          # 招聘数字员工
npm run check -- <目录>/bridge.json --check   # 运行/自检机器人桥
npm run lint
```

## 启动管理台
- 终端：`npm run start`（自动构建并打开浏览器窗口 http://127.0.0.1:8787）
- 双击：`launch/Cowork.vbs`(Win) · `launch/Cowork.command`(macOS) · `launch/start-cowork.sh`(Linux)
- 开发模式：终端 A `npm run server`，终端 B `npm run dev`，浏览器打开 http://127.0.0.1:5173

## 添加数字员工
1. 飞书开放平台建「企业自建应用」→ 加机器人能力 → 开权限(im:message/im:chat) → 事件订阅选「长连接」并订阅 `im.message.receive_v1` → 发布版本。
2. 管理台「招聘数字员工」填名称/岗位/凭证，或直接编辑员工目录 `bridge.json`。
3. 点「上岗」，去群里 @ 它对话。

## 功能
- 团队总览、员工 CRUD、上岗/下岗（状态持久化，重启自动恢复）
- 工作记录 + 🧠 思考日志（解析 Codex 会话文件）
- 能力库：MCP 全局管理、员工按需启用（上岗自动注入 .codex/config.toml）
  - 远程 MCP 内置 OAuth 2.1：浏览器授权、令牌自动回填并每日刷新，能力库显示已登录与工具清单。
  - 自我学习：对话自动沉淀技能与记忆并回灌；重置上下文不清空学习成果。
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
