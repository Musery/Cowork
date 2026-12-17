# 架构说明 · 渡 Ferry

把任意 IM 机器人接入 AI 引擎（Codex）的编排中枢。分层解耦，平台可插拔。

## 分层

```
bridge.cjs            薄入口：读配置 → 选渠道 → 交给编排层
lib/
├── bot.js            编排层：队列/白名单/命令/记录（平台无关，无 IM 字样）
├── engine.js         引擎层：Codex exec/resume + 会话文件解析（底座）
├── store.js          持久化：会话映射 + 历史落库（平台无关）
└── channels/
    ├── base.js       渠道契约（新平台照此实现）
    ├── feishu.js     飞书实现
    └── index.js      注册表 + 工厂 + 平台路线图
admin/
├── server.js         管理台后端（零依赖）：CRUD/进程/历史/思考/品牌元信息
├── index.html/app.js/styles.css   界面
└── launcher.js       桌面窗口启动（Edge 应用模式）
```

## 数据流（反向推）

```
用户在群里 @机器人
  → channel.normalize() 归一成 {chatId, senderId, text, messageId}
  → bot 编排：白名单 → 思考中 → engine.ask({cwd,sid,prompt,model,sandbox})
  → Codex 返回答案（resume 保持上下文）
  → channel.send() 发回群 → store.record() 落 history.jsonl
管理台读 history.jsonl + engine.parseSession(sessionId) 还原 🧠思考/🔧工具
```

## 新增一个平台（如钉钉）——只需两步

1. 新建 `lib/channels/dingtalk.js`，`class DingtalkChannel extends Channel`，实现四个方法：
   - `static check(cfg)` 依赖自检
   - `start(onMessage)` 建连，收到消息时回调归一后的 msg
   - `send(chatId, text)` 发消息
   - `stop()` 关连接
2. 在 `lib/channels/index.js` 的 `registry` 加一行 `dingtalk: require("./dingtalk")`，并在 `roadmap` 把它改成 `ready`。

编排层、存储、引擎、管理台**全部零改动**——界面会自动出现该平台，`bridge.json` 里 `platform:"dingtalk"` 即生效。

## 配置字段（每机器人 bridge.json）

| 字段 | 说明 |
|---|---|
| platform | 渠道名（feishu/dingtalk/…），默认 feishu |
| appId / appSecret | 平台接入凭证 |
| codexCwd | 该机器人的 Codex 工作目录（人设见其 AGENTS.md） |
| model | 留空＝默认 |
| sandbox | workspace-write / read-only / danger-full-access |
| allowedUsers | 授权用户 ID 白名单；空＝拒绝所有人；`*`＝全员 |

## 安全

- 白名单默认拒绝所有人；未授权用户 @ 机器人会回显其 ID，管理员手动加白。
- Codex 沙箱限定在 codexCwd 目录内（workspace-write）。
- 凭证文件 bridge.json 已加入各目录 .gitignore。
