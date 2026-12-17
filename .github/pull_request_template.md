## 变更说明
<!-- 做了什么、为什么。关联的 issue 用 Closes #123 -->

## 类型
- [ ] 缺陷修复 (bug)
- [ ] 新功能 (feature)
- [ ] 新 IM 渠道接入 (channel)
- [ ] 文档 / 重构 (docs/refactor)

## 自检清单
- [ ] 遵循分层边界：新渠道只动 `lib/channels/` + `index.js` 登记，未污染 `lib/bot.js`
- [ ] 遵守零依赖优先；确需新依赖已在 PR 中说明理由
- [ ] 语法自检通过：`npm run lint`（即 `node --check` 全量）
- [ ] 未提交任何凭证/运行数据（bridge.json、history.jsonl、token 等已被 .gitignore 覆盖）
- [ ] 涉及用户可见行为已更新 README / CHANGELOG

## 截图/日志（可选）
