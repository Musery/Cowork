// 渠道抽象基类：任何 IM 平台（飞书/钉钉/企业微信…）接入，都实现这个契约。
// 编排层 bot.js 只依赖这些方法，不关心具体平台。
class Channel {
  constructor(cfg) { this.cfg = cfg; }
  static id = "base";
  static label = "抽象基类";
  // 静态自检：依赖是否就绪（SDK 是否装、凭证是否填）。返回 {ok, msg}
  static async check(cfg) { return { ok: false, msg: "未实现" }; }
  // 建立连接。onMessage(msg) 收到统一格式消息时回调。
  // msg = { chatId, senderId, text, messageId, raw }
  start(onMessage) { throw new Error("Channel.start 未实现"); }
  // 发送文本到某会话。返回 Promise。
  async send(chatId, text) { throw new Error("Channel.send 未实现"); }
  // 能力位：是否支持用消息表情回复标记处理状态。不支持的平台为 false，编排层将退回文本提示。
  supportsReact = false;
  supportsRich = false;
  async sendFile(c,fp){throw new Error('no sendFile');}
  // 对某条用户消息做表情回复（phase: "start"|"end"），返回是否成功。
  async react(messageId, phase) { return false; }
  // 关闭连接，释放资源。
  stop() {}
}
module.exports = { Channel };
