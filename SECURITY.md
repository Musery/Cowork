# 安全策略 Security Policy

Cowork 会把 IM 平台凭证（appId/appSecret）、Codex 工作目录与用户消息持久化到本地文件。
我们认真对待其中的安全问题。

## 支持的版本 Supported Versions

| 版本 | 是否支持 |
|---|---|
| latest | ✅ |

## 报告漏洞 Reporting a Vulnerability

- **请勿在公开 Issue 中报告安全漏洞。**
- 通过 GitHub 私有安全报告：仓库页 **Security → Report a vulnerability**，或联系维护者（见下）。
- 我们会在 **72 小时**内确认收到，尽力在 **7 天**内给出修复或答复。

## 凭证与数据保护（使用须知）

本项目内置以下安全默认，请勿关闭：

1. **不入库的敏感文件**：`bridge.json`（含 appSecret）、`history.jsonl`、`chat-sessions.json`、
   `capabilities.json`、`inbox.jsonl`、`.codex/` 已在根 `.gitignore` 中排除。
2. **白名单默认拒绝**：`allowedUsers` 为空时拒绝所有用户；`*` 才表示全员放行。
3. **Codex 沙箱**：建议 `sandbox: workspace-write` 限定在 `codexCwd` 内；
   非必要不要用 `danger-full-access`。
4. **管理台仅本地监听**：`admin` 服务绑定 `127.0.0.1:8787`，不要直接暴露到公网。

如果你在自己的部署里二次分发或改写，请对最终用户的数据安全负责。

## 联系 Contact

维护者 GitHub 账号：**Musery**（<https://github.com/Musery>）。请优先通过上方 GitHub 私有安全报告提交，无需另设邮箱。
