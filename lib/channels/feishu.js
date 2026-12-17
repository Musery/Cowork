// 飞书渠道实现：把 im.message.receive_v1 事件归一成统一 msg，交给编排层。
const path = require("path");
const { Channel } = require("./base");
const SDK = path.join(__dirname, "..", "..", "_runtime", "node_modules", "@larksuiteoapi", "node-sdk");

class FeishuChannel extends Channel {
  static id = "feishu";
  static label = "飞书";
  constructor(cfg) {
    super(cfg);
    this.Lark = require(SDK);
    this.domain = (cfg.domain || "https://open.feishu.cn").replace(/\/$/, "");
    this.client = new this.Lark.Client({ appId: cfg.appId, appSecret: cfg.appSecret });
    this.seen = new Set();
    this.ws = null;
    this.botOpenId = null; // 本机器人自身 open_id，用于群聊 @ 判定
  }
  static async check(cfg) {
    if (!cfg.appId || !/^cli_/.test(cfg.appId) || /填/.test(cfg.appId)) return { ok: false, msg: "App ID 未填（应为 cli_ 开头）" };
    if (!cfg.appSecret || /填/.test(cfg.appSecret)) return { ok: false, msg: "App Secret 未填" };
    try { require(SDK); } catch { return { ok: false, msg: "飞书 SDK 未安装（_runtime）" }; }
    return { ok: true, msg: "依赖就绪" };
  }
  // 获取本机器人 open_id（bot/v3/info 无需权限）
  async resolveBotId() {
    try {
      const tr = await fetch(this.domain + "/open-apis/auth/v3/tenant_access_token/internal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ app_id: this.cfg.appId, app_secret: this.cfg.appSecret }) });
      const tj = await tr.json();
      const token = tj.tenant_access_token;
      if (!token) { console.error("[feishu] 获取 tenant_access_token 失败:", JSON.stringify(tj).slice(0, 160)); return; }
      const br = await fetch(this.domain + "/open-apis/bot/v3/info", { headers: { Authorization: "Bearer " + token } });
      const bj = await br.json();
      this.botOpenId = (bj.bot && bj.bot.open_id) || null;
      if (this.botOpenId) console.log("[feishu] 本机器人 open_id:", this.botOpenId);
      else console.warn("[feishu] ⚠ 未取到机器人 open_id，群聊消息将被忽略（仅单聊可用）");
    } catch (e) { console.error("[feishu] resolveBotId 异常:", e.message); }
  }
  // 归一化：非文本 / 重复 / 群聊未@我 → 返回 null
  normalize(ev) {
    const m = ev.message;
    if (!m || !m.chat_id || m.message_type !== "text") return null;
    if (m.chat_type === "group") {
      const mentions = m.mentions || [];
      if (mentions.length) {
        // 消息里 @ 了对象：只有 @ 到我才响应，否则不抢答
        if (!this.botOpenId) return null;
        const atMe = mentions.some(x => x && x.id && x.id.open_id === this.botOpenId);
        if (!atMe) return null;
      }
      // 没有 @ 任何人：默认参与，继续走 AI 思考响应
    }
    if (m.message_id && this.seen.has(m.message_id)) return null;
    if (m.message_id) { this.seen.add(m.message_id); if (this.seen.size > 800) this.seen.delete(this.seen.values().next().value); }
    let text = ""; try { text = JSON.parse(m.content).text || ""; } catch { text = String(m.content || ""); }
    text = text.replace(/@_user_\d+/g, "").trim();
    if (!text) return null;
    return {
      chatId: m.chat_id, chatType: m.chat_type || "p2p",
      senderId: (ev.sender && ev.sender.sender_id && ev.sender.sender_id.open_id) || "",
      text, messageId: m.message_id, raw: ev,
    };
  }
  async start(onMessage) {
    await this.resolveBotId();
    const dispatcher = new this.Lark.EventDispatcher({}).register({
      "im.message.receive_v1": async (ev) => {
        try { const msg = this.normalize(ev); if (msg) onMessage(msg); }
        catch (e) { console.error("[feishu] normalize:", e.message); }
      },
    });
    this.ws = new this.Lark.WSClient({ appId: this.cfg.appId, appSecret: this.cfg.appSecret });
    this.ws.start({ eventDispatcher: dispatcher });
  }
  async send(chatId, text) {
    const body = (text || "").length > 4000 ? text.slice(0, 3980) + "\n…（已截断）" : (text || "");
    return this.client.im.message.create({
      params: { receive_id_type: "chat_id" },
      data: { receive_id: chatId, msg_type: "text", content: JSON.stringify({ text: body }) },
    });
  }
  stop() { try { if (this.ws && this.ws.close) this.ws.close(); } catch {} }
}
module.exports = FeishuChannel;
