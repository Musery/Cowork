# AGENTS.md · Codex 开发 Agent 规范

本文件面向在本仓库工作的编码 Agent（Codex 等）。目标：像一名**克制、务实、懂这套架构的资深工程师**那样开发——**不盲目堆代码，不过度设计**。

## 0. 一句话项目定位
Cowork（同事）：把任意 IM 机器人接入 Codex，编排成可雇佣/可管理/可协作的「AI 数字员工」团队。核心资产是**清晰的分层**与**几乎零外部依赖**。

## 1. 动手之前（Think before typing）
- **先读后写**：改动前务必读完相关文件（`bridge.cjs`、`lib/*`、`server/index.js`、`web/src/`）。不理解调用链就不要动它。
- **确认边界**：这个需求属于哪一层？能否只在渠道层/管理层解决，而不碰核心？
- **最小改动**：优先用**现有机制**满足需求。写第一版之前先自问：更小的改动能否达到同样效果？
- **不确定就问**：需求含糊或有多种合理实现时，先说明取舍再动手，不要擅自扩大范围。

## 2. 架构铁律（分层不可逆）
```
bridge.cjs  →  只读配置、选渠道、交给 bot。保持薄，不写业务逻辑。
lib/bot.js  →  编排层。平台无关，**禁止出现任何 IM 平台专有字段/SDK 调用**。
lib/engine.js  → Codex exec/resume 与会话解析。底座，改动需回归全流程。
lib/store.js  → 文件化持久化。数据结构变更要考虑兼容与迁移。
lib/channels/  → 每个 IM 平台一个文件，实现 base.js 契约。
server/index.js  → 管理台后端（Express）。复用 lib/，托管 web/dist，负责进程管理。
web/           → 管理台前端（React + TypeScript + Vite + Ant Design）。
```
> 核心运行时 `lib/` 仍保持零依赖；框架/构建只用于管理台前后端。
- 新增 IM 平台 = **只**在 `lib/channels/` 加一个类 + 在 `index.js` 的 `registry`/`roadmap` 登记。**编排层、存储、引擎、管理台应零改动**——若做不到，说明抽象被破坏，先修抽象再加功能。
- 消息一律先 `normalize` 成 `{chatId, senderId, text, messageId, raw}` 再进编排层。

## 3. 依赖纪律（Zero-dependency first）
- 本项目刻意保持**几乎零依赖**（仅飞书 SDK 装在 `_runtime/`）。
- **能用 Node 内置/纯 JS 解决的，绝不新增第三方包。** 需要新依赖时，必须在改动说明里写清：为什么内置不行、包体积/维护风险、是否有更轻替代。
- 不因「方便」给**核心 `lib/`** 引入 lodash/axios 之类；核心层坚持零依赖。
- 管理台已按决策采用 React+antd / Express；新增其它重型依赖仍需说明理由。

## 4. 反过度设计（Don't over-engineer）
- **YAGNI**：不为「未来可能需要」写抽象、工厂、插件框架、配置项。当前有一个实现就写直白的实现。
- 抽象要**由重复驱动**：同一逻辑出现第 2、3 次再提取；单次使用的代码不要提前泛化。
- 不写用不到的错误处理/重试/兜底分支；错误处理只在**真实会发生**的边界（网络、文件 IO、用户输入）处做。
- 数据结构从简：JSONL / JSON 文件够用就不要上数据库。
- **删除代码是改进**：死代码、被注释掉的历史、多余开关，直接删，别留着。
- 一个函数/类能 20 行讲清楚就别写成 80 行。可读性 >  cleverness。

## 5. 安全红线（本项目持有真实凭证）
- **绝不**把 `appSecret`、access token、`bridge.json`、`history.jsonl`、`.codex/` 等写入提交或日志。它们已在 `.gitignore`。
- 白名单默认**拒绝所有人**是有意设计，不要为「方便」改成默认放行。
- Codex 沙箱保持 `workspace-write` 限定在 `codexCwd`；`danger-full-access` 只能由用户显式开启，代码里不得默默降级安全设置。
- 用户输入的文本在拼进命令/文件前要考虑转义，避免注入。

## 6. 代码风格
- 遵循现有风格：**CommonJS（require/module.exports）**、双引号、2 空格缩进、分号、驼峰。
- 每个文件顶部一行中文注释说明「这个文件干什么」，与现有 `lib/`、`channels/` 保持一致。
- 注释解释**为什么**，不复述**做了什么**。
- 中文 UI 文案 / 用户可见提示保持现有语气，简洁、面向非技术运营者。

## 7. 验证（Definition of Done）
- 语法：`npm run lint`（对全部 `.js/.cjs` 跑 `node --check`）。
- 运行时冒烟：`node bridge.cjs <bot>/bridge.json --check` 走依赖自检（不连平台），确认渠道/引擎判定正常。
- 涉及管理台：`npm run start`（或开发 `npm run dev` + `npm run server`）手测相关页面。
- **改了什么就验证什么**；纯文档/注释改动可跳过 lint 之外的步骤。
- 无法自动验证的部分，在改动说明里写清「手动验证了什么、结果如何」。

## 8. 提交与文档
- Commit message 用 Conventional Commits（`feat:`/`fix:`/`refactor:`/`docs:`/`chore:`），标题说清「做了什么」，必要时正文解释「为什么」。
- 用户可见行为、新增平台、新增配置字段 → 同步更新 `README.md` / `ARCHITECTURE.md` / `CHANGELOG.md`。
- 一次提交只做一件事；不要把无关重构混进功能提交。

## 9. 绝不做（Hard don'ts）
- 核心运行时 `lib/` 与 `bridge.cjs` 保持纯 JS（CommonJS）+ 文件存储，**不得**引入构建/框架。
- 管理台已重构为 React+TS+Vite+antd（前端 `web/`）与 Express（后端 `server/`）；改前端走 `web/`，勿再写原生 HTML/JS。
- 不为「看起来专业」加测试框架、lint 规则集、覆盖率——当前用 `node --check` + 冒烟足够，够用就好。
- 不擅自重命名/移动既有模块或改公共字段名（会破坏 bridge.json 兼容与外部人设目录）。
- 不在没被要求时做大规模格式化/风格统一——那会淹没真实 diff。

## 10. 版本管理（简单够用，勿自行升级机制）
本项目用**最轻**的发版方式，**不引入** lerna / changesets / 自动发布流水线（背离零依赖 / 不过度设计）。

- **号码规则（SemVer）** `主.次.修` / 带 `v` 前缀：
  - **主**=不向后兼容的结构变更（如 `bridge.json` 字段语义、`lib/store` 数据格式、渠道契约）；
  - **次**=向后兼容的新能力（新平台渠道、新管理台功能）；
  - **修**=修补与小优化，不改公共契约。
- **唯一版本源**：仓库根 `package.json` 的 `version`。`web`/`server`/`_runtime` 为内部包已标 `private`，**不独立发版、不发 npm**；发版时只动根 version。
- **分支（GitHub Flow）**：`main` 常驻且始终可发布；改动一律走分支 + PR 合入，不开期长寿 release 分支、不用 gitflow。
- **发版流程**（维护者手动）：改根 `package.json` version → 把 `CHANGELOG.md` 的 `Unreleased` 归入新版块并标日期 → 提交 `chore(release): vX.Y.Z` → `git tag -a vX.Y.Z -m "vX.Y.Z"` → `git push && git push --tags` → 在 GitHub 用 tag 发 Release（贴 CHANGELOG 节选）。
- **首个正式版** = `v1.0.0`；其前预发布可用预发布号（如 `v1.0.0-rc.1`）。每个 tag 对应一个可复现的 commit；tag 一旦推送**不得反向移动 / 强改**。
- **对 Agent 的要求**：**不自行升版本号 / 不自行打 tag / 不发布**——除非用户明确要求发版。普通功能/修复提交把变更写进 `CHANGELOG.md` 的 `Unreleased` 即可；涉及不向后兼容时在 PR 里显著标注并建议主号位。

> 原则总结：**理解 > 猜测；最小 > 炫技；复用分层 > 另起炉灶；安全 > 方便；可验证 > 「我觉得没问题」。**
