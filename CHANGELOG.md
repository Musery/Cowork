# 更新日志 Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与
[语义化版本](https://semver.org/lang/zh-CN/) 规范。

## [Unreleased]

### Changed
- **新消息可实时注入正在执行的那一轮（steer）**（新增 `lib/appserver.js` + `lib/engine.js` + `lib/bot.js`）：
  员工执行一条消息的过程中若再来新消息，不再排队干等，而是注入到当前正在进行的活动轮次（Codex app-server 的 `turn/steer`，实测生效）。
  实现为新增一个可选的 app-server 会话载体：`engine.beginTurn` 以 stdio JSON-RPC 驱动 `codex app-server`（复用 `childEnv` 剥离 harness 变量，MCP 联网经 `thread/start.config` 生效）；
  bot 主对话轮次切到该载体，同一 `chatId` 复用会话（可连续多轮），新消息走 `steer`，`/stop` 走 `turn/interrupt`（异常/中断仍提示且不提前打 ✅），`/new` 销毁会话，另有 10 分钟空闲回收避免进程堆积。
  **分层不变、零新增依赖、exec 仍为自动兜底**：app-server 起不来或出错即回退原有一次性 `codex exec`；分身委派与只读生成仍走 exec，不受影响。threadId 内嵌于 rollout 文件名，`parseSession`/工作记录照常可读。
- **过程播报改为播报 Codex 真实响应；done 仅在任务完成时出现**（`lib/engine.js` + `lib/bot.js` + `lib/channels/feishu.js`）：
  `engine.ask` 新增 `onMessage` 回调，启用 `--json` 流式逐条捕获 Codex 的非思考正文（`item.completed` 的 `agent_message`，跳过 `reasoning` 思考）；
  `bot` 把每一条这样的响应（剔除隐藏标记后）实时播报给用户并记入工作日志(type:progress)，不再只播报一次后静默；
  最终答复若与最近一次流式内容重合则去重不重复发送；✅DONE 严格只在任务成功完成时触发，
  被 `/stop`/超时中断或处理异常改走新 `abort` 反应（撤下 🤔、不标记 ✅）并提示「⚠️ 本次任务已中断/异常中断」。
  飞书新增 `abortEmoji`(默认 STOP) 与 `react("abort")`；`canReact` 上提以让异常分支也能撤表情。
- **分身委派增加"过程播报"，✅ 严格延后到最终答复**（`lib/bot.js`）：此前一次对话只在开头发一条占位、随后静默直到最终回复，且让人误以为已 done。现在委派链路会在关键节点主动播报（均为对用户可见的总结性信息，并记入工作日志 type:progress）：A 的过程说明 → 「🔄 正在请同事X协助」→「📥 X 已完成反馈：<结果摘要>」→「🧩 正在汇总…」→ 最终答复。✅ 表情只在最终答复发出后才触发（start/end 时序不变），过程中不再提前"已完成"。
- **协作机制重构：群内 @ 接力 → 分身委派**（`lib/bot.js` + `server/index.js` + `lib/store.js` + `bridge.cjs`）：
  彻底移除"回复里写 @同事名 → 老板确认 → 转达对方收件箱 → 同群再回复"的接力链路（该链路靠 hop/确认词/道别词勉强防循环，仍易出现两个机器人群内互聊的死循环）。
  新机制：主员工 A 回复输出隐藏标记 `[[CALL target="B" task="…"]]`，编排层据此在 **B 的工作目录**起一个**全新、私有**的 Codex 会话（携带 B 的完整档案：岗位/灵魂/MCP/技能/记忆），把结果回填让 A 整合后**统一由 A 回复到主对话**；任务完成即 `deleteSession` **销毁分身**；分身若学到 `[[MEMORY]]/[[SKILL]]` 会归并回 **B 本人**的记忆与技能库。
  约束（按需求）：分身调用**无需老板确认**；分身 B **不可再调用** C（输出里的 CALL 被忽略，需他人协作要交回主 A 决定）；归并目标为**被调用方 B**；一条用户消息最多 `MAX_DELEGATE`(默2) 轮委派防循环。AGENTS.md 协作规范同步改写；`store.js` 移除 inbox 相关、`bridge.cjs` 移除 `startRelay`、前端删除"协作确认/取消词"输入框。
- **自学技能增加取名规范与同类去重**（`lib/bot.js` + `server/index.js`）：`persistLearn` 沉淀技能前先取「本员工+全局」技能清单查重——同名视为迭代覆盖并记日志；近似同类（字符重叠≥0.6）自动加 `_v2/_v3` 后缀避免静默覆盖；全新则新建。`AGENTS.md` 自我学习段补充取名要求（简洁动宾短语、≤12 字、先查同类优先更新而非新建）。
- **自学沉淀技能改为员工级隔离**（`lib/capabilities.js` + `lib/bot.js`）：模型自我学习产生的技能原写入全局 `~/.codex/skills`（所有员工共享），现写入本员工 `<codexCwd>/.codex/skills`（实测 Codex 以项目级自动发现并与全局技能合并），实现"谁的技能归谁"。管理台手动新增技能仍为全局（`addSkill` 第三参 `baseDir` 缺省不变）。`<cwd>/.codex` 已在根 `.gitignore`。
- **管理台按钮文案对齐状态**（`web/src/pages/EmployeeDetail.tsx`）：在岗时按钮显示「离岗」、停止时按钮显示「回岗」；操作提示为「已离岗/已在岗」，状态胶囊仍为「在岗/离岗」。

### Refactor
- **统一隐藏标记解析**（`lib/bot.js`）：`extractSchedules` 复用与 SKILL/MEMORY/FILE 同款的 `parseMarkers`/`getAttr`，删除自带的重复正则与内联解析，消除同一逻辑两处实现（经等价性用例验证：新旧解析结果完全一致）。

### Fixed
- **飞书发文件不自动下载 / 附件被静默丢弃**（`lib/channels/feishu.js`）：加固入站附件处理——`downloadResource` 失败时打出飞书返回的 `code/msg`（并识别 HTTP 200 但 body 为 JSON 错误的情况，常见于缺 `im:resource` 权限），成功后打日志；`buildText` 对 file/image/audio/media 及未知类型均返回非空文本，杜绝"发了文件机器人毫无反应"（旧逻辑下载失败返回空串→整条被丢）；`normalize` 增加入站 `message_type` 诊断日志。
- **管理台「工作记录」不渲染 Markdown**（新增 `web/src/components/md.tsx` + `WorklogChat.tsx` + `styles.css`）：早前改成 Codex 终端流时助手正文按纯文本渲染，导致 `#`/`**`/代码块/列表等原样显示、看不到格式。现加一个零依赖的轻量 Markdown 渲染（标题/加粗/斜体/行内码/代码块/链接/列表/引用/分隔线），仅用于助手正文，深色终端主题适配；用 React 节点拼接，天然防 HTML 注入。
- **飞书回复的 Markdown 不渲染格式**（`lib/channels/feishu.js`）：出站命中 Markdown 原走 Card 1.0 `markdown` 组件，对标题/列表支持有限，符号原样显示。改用 `post` 富文本 + `md` 标签（飞书按 CommonMark+GFM 渲染），标题/列表/代码块/链接/引用可正常显示。已知限制：`post` 的 `md` 不支持 GFM 管道表格，会退化为纯文本。
- **技能支持删除且带权限提示**（`lib/capabilities.js` + `server/index.js` + 管理台）：新增 `removeSkill` 与 `DELETE /api/skills`（全局技能）、`DELETE /api/bots/:name/skills/:id`（本员工技能）；前端员工「技能」页与能力库全局技能均可删除，删除前有 Popconfirm 二次确认，并明确提示"全局技能被所有员工共享、删除影响整个团队"，防误删。
- **技能"只能看个名字、看不到内容"**（`lib/capabilities.js` + 管理台）：`scanSkills` 原先只读 `name`/`description`，从不返回正文，且自学技能已改存员工 `<codexCwd>/.codex/skills` 后全局扫描根本看不到。现 `scanSkills` 返回 `content` 并支持多来源（本员工 + 全局，员工级覆盖同名）；新增 `GET /api/bots/:name/skills`；员工详情新增「技能」页、能力库技能标签可点开查看完整 `SKILL.md` 内容。
- **员工无法联网调用远程 MCP（"工具/MCP 不可用"根因）**（`lib/engine.js` + `lib/bot.js`）：实测 project 级 `.codex/config.toml` 的 `network_access=true` 受 *trusted repository* 门槛限制，在 `exec` 时不生效（沙箱仍禁网，curl 连内网 MCP 直接 `NET=000`）；MCP 服务器虽被列出却无法访问，表现为工具/MCP 临时不可用。改为：员工启用 MCP 时，`engine.ask` 追加会话标记 `-c sandbox_workspace_write.network_access=true`（不受信任门槛限制，实测 `NET=401` 可连通）。仅对有 MCP 的员工放开，read-only 生成等路径不受影响。
- **对话注入的 MCP 工具清单被截断为 30 个**（`lib/bot.js`）：`conversationContext` 原 `(toolNames||[]).slice(0,30)`，而实际工具可达 66+，导致模型看不到、也不会调用未注入的工具。改为全量注入并标注总数（仅在超 120 个时截断兜底，避免首轮 prompt 过大）。
- **手动「离岗」后重启服务又被自动上岗**（`server/index.js`）：`startBot` 会写 `autoStart=true`，但原 `stopBot` 不清除，导致 server 重启时 `restoreAutoStart()` 把已手动下岗的员工重新拉起。现 `stopBot` 同时置 `autoStart=false`，使「离岗」成为显式停止意图、重启后保持离岗。
- **解雇/重启后员工仍在岗（脱离跟踪的孤儿进程）**（`server/index.js`）：bridge 子进程为 detached 启动，server 崩溃/强杀后子进程存活却不再被 `procs` 跟踪，此时删除目录进程仍在回复、表现为「没删掉/还在岗」。新增 `killOrphans(name)` 按命令行里的 `bridge.cjs + 该员工目录 bridge.json` 精确匹配清理；`stopBot` 删除前调用、`startBot` 启动前调用（防双开重复回复）。删除后若目录仍存在返回 500，前端「解雇失败」可见。
- **Windows 启动报「ps 不是内部或外部命令」**（`server/index.js`）：上条 `killOrphans` 仅用 `ps`，Windows 无此命令且 `execSync` 默认透传子进程 stderr，导致启动/启停时反复刷错。改为跨平台（Windows 用 `wmic process get ProcessId,CommandLine /format:list`、其余用 `ps`）并统一 `stdio:[ignore,pipe,ignore]`，命令缺失也不再污染控制台。
- **飞书收到文件/图片不下载**（`lib/channels/feishu.js`）：补上缺失的 `require("fs")`。此前 `downloadResource`/`sendFile` 调用 `fs.*` 触发 `ReferenceError` 被吞掉，导致入站文件静默失败（`node --check` 只查语法、查不出未定义引用，故此前漏过）。
- **飞书附件下载改为「代码先行 + 路径回灌」**（`lib/channels/feishu.js`）：收到文件/图片/富文本内嵌图片时，先由 `downloadResource` 下载到工作空间 `uploads/`，再把本地绝对路径写进对话告知 Codex；下载失败也回非空中文提示（多指向缺 `im:resource` 读消息资源权限），杜绝「有附件却被静默丢弃」。附件是否下载完全由代码决定，不依赖模型。
- **员工运行时被沙箱拦截 "app runtime provisioning service is unavailable"**（`lib/engine.js`）：启动内层 Codex 时清理父进程（管理台/harness）注入的嵌套会话环境变量（`CODEX_SESSION_ID/THREAD_ID/TOOL_CALL_ID/INTERNAL_ORIGINATOR_OVERRIDE/PERMISSION_PROFILE/VERSION` 及 PATH 中的 seatbelt `arg0` 沙箱目录），避免内层 Codex 误判自身已处于某 runtime 会话而去连接不可达的 app-runtime 供给服务；鉴权所需的 `HOME`/`~/.codex` 配置保持不变。
- **定时/接力消息首轮缺少上下文**（`lib/bot.js`）：上下文注入条件原为 `(sid || msg.schedule ? "" : conversationContext())`，因运算符优先级实际把「定时/接力」一并跳过注入，导致该会话首次触发时模型拿不到身份/记忆/MCP 上下文。修正为 `(sid ? "" : conversationContext())`——只要该会话尚无 Codex sid 就注入，续聊靠历史不重复注入。
- **发文件失败的工作记录 hop 恒为 0**（`lib/bot.js`）：`deliverFiles` 改为透传真实 `hop`，同事接力/定时场景下发文件失败的日志不再失真。

### Added
- **启用 MCP 的员工默认放开沙箱网络**（`lib/capabilities.js`）：上岗生成 `.codex/config.toml` 时，若该员工确实启用了 MCP，则自动写入 `[sandbox_workspace_write] network_access = true`，使模型可在 `workspace-write` 沙箱内通过脚本/工具联网取数（此前默认禁网，远程 MCP 与外部 API 调用会被拦）。未启用 MCP 的员工不写此段，保持沙箱默认安全；不改 `sandbox_mode`、不使用 `danger-full-access`。

- **飞书富文本与文件收发**（`lib/channels/feishu.js`）：入站 post/image/file 归一为 Markdown/本地文件（下载到 `codexCwd/uploads/`），以 post 富文本消息渲染；新增 `sendFile()` 上传并发送文件，缺 `im:resource` 权限时回中文提示。编排层新增 `[[FILE path="…"]]` 标记：模型给出本地路径后由 `lib/bot.js:deliverFiles` 经渠道发出（`base.js` 加 `supportsRich`/`sendFile` 桩，渠道无关）。
- **工作记录改为 Codex 终端流 UI**（`web/src/components/WorklogChat.tsx` + `styles.css`）：等宽字体、无气泡，`❯ 用户`/`⏺ 助手`，工具调用与思考做成缩进可折叠淡色块，极窄边距并保留自动贴底。
- **数字员工自我学习（自动沉淀技能与记忆）**：对话中模型发出隐藏标记 SKILL/MEMORY（与 SCHEDULE 同款机制），系统解析并对用户不可见地剥离持久化；技能写入 ~/.codex/skills（Codex 自动发现），记忆写入各员工 memory.jsonl（去重），下一轮对话自动回灌进上下文，形成越用越聪明闭环（lib/bot.js + lib/store.js + server/index.js）。能力库技能列表改为实时扫描，自主创建技能管理台可见；memory.jsonl 已 gitignore。
- **对话上下文自动注入已启用的 MCP**（`lib/bot.js`）：数字员工每轮对话的系统提示带上「已启用 MCP 服务名 + 可用工具清单」，
  模型据此直接回答“我有哪些 MCP/工具”，不必再去翻 `config.toml`。工具名来自 `/tools` 探测后的本地缓存 `mcp.toolNames`（核心层零网络）。
- 探测 `tools/list` 成功后缓存工具名到 `mcp.toolNames`，并即时重写**在岗**员工的 `config.toml`（`/tools` 与保存能力后），无需重新上岗即可生效。
- **MCP OAuth 令牌有效期 + 每日自动刷新**（`server/oauth.js`）：授权时保存 `access_token/refresh_token/expires_at`；
  `validToken()` 在临期(60s)时自动用 refresh_token 换新并落盘；server 启动后及每 24h 调 `refreshAll()` 刷新全部已授权 MCP，并重写在岗员工 config.toml。
- **MCP 登录状态 + 工具列表**（`server/oauth.js` + 能力库抽屉）：鉴权成功后以 `Authorization` 走 streamable HTTP（initialize→tools/list）拉取
  `mcp.json` 工具集；抽屉新增「登录状态」列，显示 已登录(附可点开的工具清单)/未登录/检测中，并提供「去授权/刷新状态」。手填 Token 同样可探测。
- **MCP OAuth 2.1 改为后端内置完整流程**（新增 `server/oauth.js`）：服务发现 + 动态注册(DCR) + PKCE + 回调换令牌，
  全部基于 Node 内置 `crypto`/`http`/`fetch`，零新增依赖、不触碰 `lib/` 核心。点「OAuth 授权」直接打开授权页，
  浏览器登录后令牌**自动回填**为该 MCP 的 `Authorization: Bearer <token>` 并持久化（前端轮询 `/oauth-status`）。
  自实现原因：`codex mcp login` 只读全局配置、且对部分 host 的元数据校验存在边界问题，导致有提示无窗口/误报元数据不可用。
- **能力库 MCP：一键打开认证地址 + 自动填充 Authorization**（`web/CapabilityDrawer`）：
  远程型 MCP 可填「认证页地址」，点「打开认证地址登录」在浏览器登录；登录后把拿到的 token 粘贴进「自动填充」框，
  能识别 裸token / `Bearer xxx` / `Authorization: Bearer xxx` / JSON 内 token 字段，自动写入固定请求头 `Authorization`。
  `authUrl` 仅作管理台引导，不写入 Codex `config.toml`。
- **MCP 支持 OAuth 2.1 / Bearer 鉴权**（`lib/capabilities.js` + `server/index.js` + `web/CapabilityDrawer`）：
  远程 URL 型 MCP 可配置 `auth`(oauth/chatgpt)、`bearerTokenEnvVar`、固定请求头与「取自环境变量」的请求头；
  上岗时按 Codex 规范生成 `[mcp_servers.*]` 的 `url/auth/bearer_token_env_var/http_headers/env_http_headers`。
  新增 `POST /api/capabilities/:id/oauth`(发起 `codex mcp login`，浏览器授权，令牌存钥匙串自动刷新) 与 `/oauth-logout`；
  能力库抽屉对 http 型 MCP 提供「OAuth 授权 / 登出」按钮与相应表单字段。
- **按会话并发处理**（`lib/bot.js`）：消息队列由全局串行改为**按 chatId 分桶**——同一会话仍有序，不同会话并行，不再因一个长对话阻塞其它会话。
- **`/stop` 中断**（`lib/bot.js` + `lib/engine.js`）：新增 `engine.abort(key)` 按会话 kill 正在运行的 Codex 子进程；群里发 `/stop` 立即中断当前处理并抑制其后答案。
- **接力确认词可配置**（`bridge.json: relayConfirm / relayCancel` + 档案表单）：默认 同意/取消 等，可按员工自定义触发词，确认提示语随配置显示。
- 管理台整体重构为 **React + TypeScript + Vite + Ant Design**（`web/`）+ **Express** 后端（`server/`）：
  团队总览、员工详情（岗位档案 / 工作记录聊天窗口 / 工作计划 / 运行状态）、能力库抽屉、招聘与指南弹窗、跨平台统一入口 `scripts/cowork.js`（start/stop/dev/build/server/new/check/lint）。
  核心运行时 `lib/` 与 `bridge.cjs` 保持零依赖不变；废弃原 `admin/` 原生前端。
- 反向桥 `bridge.cjs`：读配置 → 选渠道 → 平台无关编排层。
- `lib/`：引擎层（Codex exec/resume + 会话解析）、编排层、持久化、花名册、cron、能力库。
- `lib/channels/`：渠道抽象（base/feishu/index），新增 IM 平台只需两步。
- `admin/`：零依赖本地管理台（团队总览 / 员工 CRUD / 上岗下岗 / 工作记录 / 🧠思考日志 / 能力库 / Soul 人格 / 群内接力 / 对话式定时计划）。
- `scripts/cowork.js`：跨平台统一入口，`npm run start/dev/server/new/check/lint` 在 Windows/macOS/Linux 行为一致（内部只调 node）。

- 对话智能上下文注入（`lib/bot.js`）：每轮对话把「身份 + 已登记的定时计划 + 防重复规则」作为系统提示前缀发给模型，让数字员工自知哪些计划已存在，从源头减少重复登记与 `[[SCHEDULE]]` 回显（与持久化去重形成双保险）。

- **重置上下文明确保留自我学习资产**（`server/index.js` + `lib/bot.js` + 员工详情）：`重置上下文`/`/new` 仅清会话映射、工作记录与待转达，**刻意不动记忆(memory.jsonl) 与 技能(~/.codex/skills)**；代码注释固定该契约，前端提示改为「记忆与技能保留」，避免被误解为清空一切。
- `buildMcpToml`：当 MCP 已有 `Authorization` Bearer 头时不再输出 `auth = "oauth"`，避免 Codex 运行时去做（已知有问题的）OAuth 握手，直接用静态令牌。
- 能力库表单占位符去业务化：MCP ID/名称示例改为通用（`my-mcp` / `示例数据服务`），不再出现具体第三方业务名。
- 能力库 MCP 表单进一步最简化：删除「无需鉴权」选项（默认令牌/OAuth 二选一）与「环境变量（KEY=VALUE）」框，连带清理无用代码。
- **修复 MCP OAuth 授权「有提示无窗口」**（`server/index.js`）：`codex mcp login <名字>` 只认全局配置，
  找不到本项目生成的项目级 server，原 `stdio:ignore + detached` 又把报错吞掉，导致静默假成功。
  改为用 `-c` 内联把 `url/auth` 直接喂给 login，并捕获子进程输出：成功才提示去浏览器，失败如实返回错误。
- **能力库鉴权进一步最简化**：彻底移除「高级」折叠、自定义请求头、Bearer 环境变量、认证页地址、OAuth 登出等可选项。http 型 MCP 仅保留「鉴权方式」三选一（无需 / 令牌 / OAuth）+ 一个令牌粘贴框；不再向 Codex 输出 `bearer_token_env_var`/`env_http_headers`，不再提供登出入口。贯彻「能不配就不配」。
- **能力库鉴权 UI 简化**（`web/CapabilityDrawer`）：http 型 MCP 改为单一「鉴权方式」下拉（无需鉴权 / 令牌 Token / OAuth 2.1），选「令牌」即出现一个粘贴框，保存时自动拼成 `Authorization: Bearer <token>`；自定义请求头、环境变量类令牌等收纳进「高级」折叠区。移除生僻的 `chatgpt` 鉴权选项。
- `scripts/cowork.js`：`start` 改为**真正的重启**——启动前自动检测并关闭旧后端（跨平台精确按端口/进程匹配，不误伤其它 node），不再因重复启动叠加多实例或端口占用；`stop` 同步收敛为同一精确杀逻辑（Win 不再 `taskkill /IM node.exe`）。

- `/api/dashboard` 改为**按 history 文件 mtime 增量缓存**（`botHistoryAgg`），未变动的员工不再每次全量解析。
- 代码优化：`lib/bot.js` 协作待确认 `pending` 增加 10 分钟 TTL 过期（防陈旧请求常驻与误触发）；`lib/roster.js` 的 `listEmployees` 加 1.5s 短缓存，避免每条消息全量读盘解析各员工 `bridge.json`。
- 数字员工协作规范强化（`buildAgentsMd`）：明确要求**优先独立完成任务**、**确需协助先向老板请示确认后再 @ 同事**、**禁止无谓往返**；不再鼓励随手 @。
- 修复总览卡片：长岗位名不再溢出压住右侧「在岗」状态胶囊——标题文字块加 `min-width:0` + 省略号截断。
- UI 细节：在岗/离岗标记由带边框 Tag 改为无边框软色胶囊 + 圆点（在线带光晕），总览卡与详情页统一；工作记录的「🧠思考 / 🔧工具」去掉外层多余容器，改为单个 `<details>`，消除“框里有框”的双层边框。
- 性能优化：`/api/bots` 改用轻量 `historyStats`（数行 + 仅解析末行）取代全量 `readHistory(100000)`；前端 `Dashboard` 改为独立 8s 轮询、不再随侧栏状态轮询被反复触发重拉 `/api/dashboard`。
- 健壮性：Express 增加统一错误处理中间件（路由抛错返回 JSON 而非崩溃/HTML）；`gen-soul` 异步调用加 try/catch 保护。
- 侧栏体验：能力库/指南按钮固定到侧栏**底部**（修复 antd `Sider` 内层容器未 flex 布局导致未置底）；左上角品牌区改为**返回首页**快捷入口（可点击 + 悬停反馈）。
- 工作记录改为**完整聊天窗口**：卡片容器 + 员工标题栏（头像/步骤数/会话数）+ 内部独立滚动的消息区，进入自动滚到最新；取代此前气泡浮在页面背景、缺乏“对话框”观感的问题。
- 表情状态标记改用能力位 `channel.supportsReact` 判定：飞书支持则**只用表情、失败也不回退文本**，并在聊天窗口顶部常驻一条权限提示；仅不支持表情的平台才退回「思考中…」文本。
- 飞书处理状态改用**消息表情回复**：收到消息给该条加 🤔`THINKING`，回复后撤下并加 ✅`DONE`，替代会一直挂在会话里的「思考中…」文本；渠道契约新增可选 `react(messageId, phase)`，不支持的平台自动退回文本提示。表情 key 可经 `bridge.json` 的 `thinkingEmoji`/`doneEmoji` 配置。
- 管理台「工作记录」改为**对话气泡 UI**：用户靠右(靛蓝)、数字员工靠左(白底+🤖头像)，🧠思考/🔧工具作为可折叠的浅色子项，整体像常见聊天窗口。
- 管理台「工作记录」重构为**工作日志时间线**：新增 `/api/bots/:name/worklog`（按去重后的会话返回 Codex 步骤流），前端把 👤用户 / 🧠思考 / 🔧工具 / 🤖回复 以竖向时间线呈现，思考与工具默认折叠、按会话分组、旧→新排列并自动滚到最新；彻底取代原先「输入/输出卡片 + 展开」造成的同一上下文重复问题。
- 开源化：补充 MIT 许可证、社区健康文件、CI 语法校验与 Codex 开发者 Agent 配置（AGENTS.md）。

### Fixed
- 修复 `server/oauth.js` 内存泄漏：用户发起 OAuth 但**未完成授权**时，`pending` 回调态在超时后不清理、长期累积；现超时一并删除。
- **修复数字员工无法调用 MCP 取数工具**（`lib/capabilities.js`）：`engine.ask` 以 `codex exec`（approval_policy=never）运行，
  headless 下凡"需审批"的 MCP 调用一律被拒（`MCP tool call requires approval, but approval policy is never`），导致取数类工具全失败。
  现在为用户主动启用的每个 MCP 生成 `default_tools_approval_mode = "approve"`——仅放行这些受信 MCP 的工具，沙箱与 shell 审批策略不变。
  已用与 bot 相同的 engine.ask 路径实测：指标工具成功返回真实数据。
- 接力死循环的**根因修复（代码级）**：`lib/channels/feishu.js` 的 `normalize` 忽略其它机器人(app)发来的群消息——此前机器人自己发的回复会被同群其它机器人“默认参与”再次触发，绕过了 hop 约束导致无限互@。协作现只经**受控的 inbox 接力**。
- 协作改为**老板确认闸门（代码强制，非提示词）**：`lib/bot.js` 中 `@同事` 不再自动转达，而是登记为待确认并向老板发起「同意/取消」请求，老板同意后由 `relayForward` 写入对方收件箱。`buildAgentsMd` 仅同步说明该行为，真正约束在代码。
- 接力循环：`lib/bot.js` 将 `MAX_HOP` 默认 3→**4**（最多 4 次往返即止），并新增**道别短路**——回复若为寒暄/致谢/道别（拜拜/收到/谢谢/不客气…）不再转发，杜绝两个员工互相“拜拜”无限往返。
- 工作记录滚动：`WorklogChat` 改为**贴底跟随**，仅当用户本就处于底部时才自动滚到最新，往上翻看时不再被 5s 轮询拽回底部。
- 修复侧栏与详情**在岗状态不一致**：侧栏 `bots` 快照只在挂载/增删时刷新，服务器自启恢复上岗后不会更新，导致显示过期状态。新增轻量 `/api/status`，前端每 4 秒及窗口聚焦时同步在岗标记。
- 修复管理台**白屏**：自定义 `manualChunks` 把 `@ant-design/icons` 与 `antd` 拆成独立 chunk，破坏了模块初始化顺序，运行时报 `Cannot read properties of undefined (reading 'primary')` 导致 React 未挂载。改为移除手写分包、交由 Vite 默认分块 + `React.lazy` 懒加载（无头浏览器验证 `#root` 正常渲染、无报错）。
- `lib/engine.js`：Codex 可执行路径改为跨平台解析（优先 `npm root -g`，兼容 nvm/volta；再退回各平台常见位置），修复 macOS/Linux 因 `process.env.APPDATA` 未定义导致启动即崩。
- `bridge.cjs`：配置文件不存在 / JSON 非法时给出友好错误并以 1 退出，不再抛原始崩栈。
- 全仓跨平台化：新增 `engine.killTree()` 统一进程树终止（Win `taskkill /T`，类 Unix 进程组 SIGKILL），替换 `engine.js`/`server.js` 中硬编码的 `taskkill`；子进程以 `detached` 启动以便可靠杀树。
- `admin/launcher.js`：去除硬编码 Windows Edge 路径，改为跨平台探测 Edge/Chrome/Chromium，缺失时退回系统默认浏览器（`open`/`xdg-open`/`start`）。
- `gen-bot.cjs`：凭证文件权限改为按平台处理（Win 用 PowerShell ACL，类 Unix 用 `chmod 600`）。
- 新增 macOS/Linux 启动器 `admin/start-console.command` / `admin/start-console.sh`；`.gitattributes` 对其强制 LF；README 安装/启动章节改为跨平台说明。
- 管理台「工作计划」：切到该标签时重新拉取 `cfg.schedules`（此前只在打开员工详情时加载一次快照，导致对话新建的计划不显示）。
- 飞书渠道：新增「上岗时间闸门」，跳过 `create_time` 早于上岗时刻的过期/补发消息，避免 下岗→上岗 后重放离线期间的旧消息（兼容毫秒/秒两种时间戳）。
- 对话式工作计划：`persistSchedules` 增加按 (chatId+cron+prompt) 的幂等去重，修复 Codex `resume` 回显旧 `[[SCHEDULE]]` 标记 / 消息重投 / 同回复重复标记导致的「同一个工作计划出现多条」。
- 管理台工作记录展开体验（`admin/app.js`）：会话步骤改为**最新在上**、🧠思考/🔧工具参数**默认折叠**、单次最多显示 12 条并提供「展开更早的 N 条」，解决长上下文需不断下翻的问题。

<!-- 发版时把 Unreleased 内容归入具体版本号，例如：
## [1.0.0] - YYYY-MM-DD
-->
