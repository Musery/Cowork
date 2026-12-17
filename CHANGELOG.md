# 更新日志 Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与
[语义化版本](https://semver.org/lang/zh-CN/) 规范。

## [Unreleased]

### Added
- 反向桥 `bridge.cjs`：读配置 → 选渠道 → 平台无关编排层。
- `lib/`：引擎层（Codex exec/resume + 会话解析）、编排层、持久化、花名册、cron、能力库。
- `lib/channels/`：渠道抽象（base/feishu/index），新增 IM 平台只需两步。
- `admin/`：零依赖本地管理台（团队总览 / 员工 CRUD / 上岗下岗 / 工作记录 / 🧠思考日志 / 能力库 / Soul 人格 / 群内接力 / 对话式定时计划）。

### Changed
- 开源化：补充 MIT 许可证、社区健康文件、CI 语法校验与 Codex 开发者 Agent 配置（AGENTS.md）。

### Fixed
- `lib/engine.js`：Codex 可执行路径改为跨平台解析（优先 `npm root -g`，兼容 nvm/volta；再退回各平台常见位置），修复 macOS/Linux 因 `process.env.APPDATA` 未定义导致启动即崩。
- `bridge.cjs`：配置文件不存在 / JSON 非法时给出友好错误并以 1 退出，不再抛原始崩栈。

<!-- 发版时把 Unreleased 内容归入具体版本号，例如：
## [1.0.0] - YYYY-MM-DD
-->
