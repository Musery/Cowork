# 贡献指南 Contributing

感谢你想让 Cowork 更好！本文件说明如何参与，以及项目遵循的工程约定。

## 快速开始

1. Fork 本仓库并克隆到本地。
2. 安装运行时依赖（飞书 SDK）：`cd _runtime && npm install`。
3. 本地跑起来：启动管理台 `node admin/launcher.js`，或运行单个机器人 `node bridge.cjs <bot目录>/bridge.json`。
4. 新建分支：`git checkout -b feat/你的改动`。
5. 提交并推送，发起 Pull Request。

## 开发约定（重要）

Cowork 奉行 **“小而清晰、零依赖优先”**，请遵循：

- **不过度设计**：能 20 行讲清楚的逻辑，不要写 200 行框架。先解决眼前问题，出现真实需求再抽象。
- **不盲目加依赖**：新增 npm 依赖前请先在 Issue/PR 里说明为什么必要。管理台后端 `admin/server.js` 坚持**零外部依赖**（仅 Node 标准库）。
- **平台无关原则**：编排层 `lib/bot.js`、存储 `lib/store.js`、引擎 `lib/engine.js` 里**不得出现具体 IM 平台字样**（如 "飞书/feishu"）。平台差异只允许封装在 `lib/channels/` 内。
- **新增一个平台**：实现 `lib/channels/base.js` 契约的四个方法（`check/start/send/stop`），在 `lib/channels/index.js` 的 `registry` 与 `roadmap` 各加一行即可，其余零改动。
- **安全默认拒绝**：任何涉及权限/白名单的改动，默认必须是「拒绝」而非「放行」。凭证（`bridge.json` 等）永远不入库。
- **代码风格**：保持现有紧凑风格；注释解释“为什么”而非“是什么”，中文注释为主。

## 提交信息

建议采用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/)：
`feat: 新增钉钉渠道` / `fix: 修复接力循环` / `docs: 更新架构说明`。

## 提 Issue / PR

- 尽量给出**复现步骤、期望行为、实际行为**。
- PR 描述改了什么、为什么、如何验证；关联对应 Issue。
- CI 会对所有 `.js/.cjs` 跑 `node --check` 语法校验，请先本地自检：
  ```bash
  find . -name '*.js' -o -name '*.cjs' | grep -v node_modules | xargs -n1 node --check
  ```

## 行为准则

参与者需遵守 [Contributor Covenant 行为准则](./CODE_OF_CONDUCT.md)。

## 安全漏洞

请勿公开提 Issue，按 [SECURITY.md](./SECURITY.md) 私下报告。
