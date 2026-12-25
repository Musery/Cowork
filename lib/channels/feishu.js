// 飞书渠道实现：把 im.message.receive_v1 事件归一成统一 msg，交给编排层。
const fs = require("fs");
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
    this.supportsReact = true;
    this.supportsRich = true;
    this.reactions = new Map(); // messageId -> reaction_id（用于思考完成后撤下）
    this.thinkingEmoji = cfg.thinkingEmoji || "THINKING"; // 飞书合法 emoji_type
    this.doneEmoji = cfg.doneEmoji || "DONE";
    this.abortEmoji = cfg.abortEmoji || "STOP"; // 异常中断标记(不支持该 emoji 时 create 静默失败, 不影响撤下 THINKING)
    this.botOpenId = null; // 本机器人自身 open_id，用于群聊 @ 判定
    this.startedAt = 0;
    this.cwd = cfg.codexCwd || process.cwd(); // 上岗时刻：用于跳过离线期间的过期消息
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
  // 富文本(post)：正文转 Markdown，其中内嵌图片按 image_key 逐个下载到工作空间，把本地路径写回对话
  async buildPost(c, messageId) {
    const zh = (c && (c.zh_cn || c.en_us)) || c || {}; const parts = [];
    for (const line of (zh.content || [])) for (const seg of (line || [])) {
      if (!seg) continue;
      if (seg.tag === 'a') parts.push('[' + (seg.text || seg.title || '') + '](' + (seg.href || '') + ')');
      else if (seg.tag === 'md') parts.push(seg.text || '');
      else if (seg.tag === 'at') parts.push('@' + (seg.user_name || ''));
      else if (seg.tag === 'img') {
        const ip = await this.downloadResource(messageId, seg.image_key, 'image', seg.file_name || 'image.png');
        parts.push(ip ? ('[图片已保存到：' + ip + ']') : '[图片下载失败：请为本应用开启 im:resource（读取消息中图片文件）权限并发版]');
      } else parts.push(seg.text || '');
    }
    return parts.join('').trim();
  }
  safeName(n) {
    return String(n || 'file').replace(/[^\w.\-\u4e00-\u9fa5]/g, '_').slice(0, 80);
  }
  async downloadResource(messageId, fileKey, type, name) {
    try {
      if (!fileKey) { console.error('[feishu] downloadResource: 缺少 fileKey/image_key'); return null; }
      const token = await this.token(); if (!token) return null;
      const kind = type === 'image' ? 'image' : 'file';
      const url = this.domain + '/open-apis/im/v1/messages/' + messageId + '/resources/' + fileKey + '?type=' + kind;
      const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
      // 飞书失败可能返回非 2xx, 也可能 200 但 body 是 JSON 错误; 两种都要识别并打出 code/msg 便于定位权限
      const ct = r.headers.get('content-type') || '';
      if (!r.ok || ct.indexOf('json') >= 0) {
        let info = ''; try { const j = await r.clone().json(); info = 'code=' + j.code + ' msg=' + j.msg; } catch (e) { info = 'status=' + r.status; }
        console.error('[feishu] 资源下载失败(' + kind + '): ' + info + ' —— 若为权限, 请在飞书开放平台为本应用开启 im:resource(读取消息中图片/文件资源)并发版');
        return null;
      }
      const buf = Buffer.from(await r.arrayBuffer());
      const dir = path.join(this.cwd, 'uploads'); fs.mkdirSync(dir, { recursive: true });
      const fp = path.join(dir, Date.now() + '-' + this.safeName(name));
      fs.writeFileSync(fp, buf); console.log('[feishu] 已下载资源 -> ' + fp); return fp;
    } catch (e) { console.error('[feishu] downloadResource:', e.message); return null; }
  }
  async token() {
    const r = await fetch(this.domain + '/open-apis/auth/v3/tenant_access_token/internal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app_id: this.cfg.appId, app_secret: this.cfg.appSecret }) });
    const j = await r.json(); return j.tenant_access_token || null;
  }
  async sendFile(chatId, filePath) {
    if (!fs.existsSync(filePath)) throw new Error('文件不存在: ' + filePath);
    const token = await this.token(); if (!token) throw new Error('获取令牌失败');
    const form = new FormData();
    form.append('file_type', 'stream');
    form.append('file_name', path.basename(filePath));
    form.append('file', new Blob([fs.readFileSync(filePath)]), path.basename(filePath));
    const up = await fetch(this.domain + '/open-apis/im/v1/files', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form });
    const uj = await up.json();
    if (!uj || uj.code !== 0 || !(uj.data && uj.data.file_key)) throw new Error('发送文件失败：' + ((uj && (uj.msg || ('code ' + uj.code))) || 'no file_key') + (uj && /99991|permission|scope/i.test(String(uj.code) + ' ' + String(uj.msg)) ? '（缺 im:resource 权限，请在飞书开放平台开启并发版）' : ''));
    const msg = { receive_id: chatId };
    msg.msg_type = 'file';
    msg.content = JSON.stringify({ file_key: uj.data.file_key });
    return this.client.im.message.create({ params: { receive_id_type: 'chat_id' }, data: msg });
  }
  isMarkdown(t) {
    t = String(t || '');
    return /(^|\n)#{1,6} |(^|\n)```|(^|\n)\s*[-*]|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/.test(t);
  }
  // 入站内容归一为文本交给编排层。附件下载全部走代码逻辑（downloadResource），成功后把工作空间内
  // 的绝对路径写进对话告知 Codex；失败也回一句非空提示，避免「有附件却被静默丢弃」且便于运营定位权限问题。
  async buildText(m) {
    let c = {}; try { c = JSON.parse(m.content) || {}; } catch (e) { c = {}; }
    if (m.message_type === 'text') return c.text || '';
    if (m.message_type === 'post') return this.buildPost(c, m.message_id);
    if (m.message_type === 'image') {
      const ip = await this.downloadResource(m.message_id, c.image_key, 'image', 'image.png');
      return ip ? ('[用户发来图片，已保存到：' + ip + ']') : '[用户发来图片，但下载失败（请为本应用开启 im:resource 读取消息资源权限并发版）]';
    }
    if (m.message_type === 'file') {
      const fp = await this.downloadResource(m.message_id, c.file_key, 'file', c.file_name || 'file');
      return fp ? ('[用户发来文件：' + (c.file_name || '') + '，已保存到：' + fp + ']') : ('[用户发来文件：' + (c.file_name || '') + '，但下载失败（请为本应用开启 im:resource 读取消息资源权限并发版）]');
    }
    if (m.message_type === 'audio' || m.message_type === 'media') {
      const key = c.file_key || c.image_key || '';
      const fp = await this.downloadResource(m.message_id, key, 'file', (m.message_type + '.bin'));
      return fp ? ('[用户发来' + (m.message_type === 'audio' ? '语音' : '视频') + '，已保存到：' + fp + ']') : ('[用户发来' + (m.message_type === 'audio' ? '语音' : '视频') + '，但下载失败（请为本应用开启 im:resource 权限并发版）]');
    }
    if (m.message_type && m.message_type !== 'text' && m.message_type !== 'post') return ('[用户发来一条 ' + m.message_type + ' 类型消息，暂不支持解析其内容]');
    return '';
  }
  async normalize(ev) {
    // 忽略其它机器人/应用发来的消息：协作走编排层的分身委派，杜绝群内机器人互相触发死循环
    if (ev && ev.sender && ev.sender.sender_type === "app") return null;
    const m = ev.message;
    if (!m || !m.chat_id) return null;
    // 跳过「上岗之前」产生的过期消息（离岗期间的历史/补发），只响应在岗后收到的新消息
    if (this.startedAt) { const ct = Number(m.create_time); if (ct) { const ms = ct < 1e11 ? ct * 1000 : ct; if (ms < this.startedAt - 3000) return null; } }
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
    console.log('[feishu] 入站消息 type=' + m.message_type + ' chat=' + m.chat_type);
    if (m.message_id && this.seen.has(m.message_id)) return null;
    if (m.message_id) { this.seen.add(m.message_id); if (this.seen.size > 800) this.seen.delete(this.seen.values().next().value); }
    let text = await this.buildText(m);
    text = text.replace(/@_user_\d+/g, "").trim();
    if (!text) return null;
    return {
      chatId: m.chat_id, chatType: m.chat_type || "p2p",
      senderId: (ev.sender && ev.sender.sender_id && ev.sender.sender_id.open_id) || "",
      text, messageId: m.message_id, raw: ev,
    };
  }
  async start(onMessage) {
    this.startedAt = Date.now(); // 记录上岗时刻
    await this.resolveBotId();
    const dispatcher = new this.Lark.EventDispatcher({}).register({
      "im.message.receive_v1": async (ev) => {
        try { const msg = await this.normalize(ev); if (msg) onMessage(msg); }
        catch (e) { console.error("[feishu] normalize:", e.message); }
      },
    });
    this.ws = new this.Lark.WSClient({ appId: this.cfg.appId, appSecret: this.cfg.appSecret });
    this.ws.start({ eventDispatcher: dispatcher });
  }
  mkdata(body, chatId) {
    if (this.isMarkdown(body)) {
      // 飞书 Card 1.0 的 markdown 组件对标题/列表支持有限；改用 post 富文本 + md 标签,
      // 由飞书按 CommonMark + GFM 渲染, 标题/列表/表格/代码块才能真正显示为格式。
      const post = { zh_cn: { content: [[{ tag: "md", text: body }]] } };
      return { receive_id: chatId, msg_type: "post", content: JSON.stringify(post) };
    }
    return { receive_id: chatId, msg_type: "text", content: JSON.stringify({ text: body }) };
  }
  async send(chatId, text) {
    const body = (text || "").length > 4000 ? text.slice(0, 3980) + "\n…（已截断）" : (text || "");
    return this.client.im.message.create({
      params: { receive_id_type: "chat_id" },
      data: this.mkdata(body, chatId),
    });
  }
  // 用消息表情回复标记处理状态：start=加 🤔THINKING；end=撤下 THINKING 并加 ✅DONE。返回是否成功。
  async react(messageId, phase) {
    if (!messageId) return false;
    try {
      if (phase === "start") {
        const r = await this.client.im.messageReaction.create({ path: { message_id: messageId }, data: { reaction_type: { emoji_type: this.thinkingEmoji } } });
        if (r && r.code === 0 && r.data && r.data.reaction_id) { this.reactions.set(messageId, r.data.reaction_id); return true; }
        console.error("[feishu] 添加表情回复(🤔)失败 code=" + (r && r.code) + " msg=" + (r && r.msg) + " — 若为权限问题，请在飞书开放平台为本应用开启「添加表情回复」权限并重新发版");
        return false;
      }
      if (phase === "end" || phase === "abort") {
        // 先撤下 🤔THINKING；end=正常完成加 ✅DONE；abort=异常中断加 ❌, 但都不在过程中触发
        const rid = this.reactions.get(messageId);
        if (rid) { try { await this.client.im.messageReaction.delete({ path: { message_id: messageId, reaction_id: rid } }); } catch {} this.reactions.delete(messageId); }
        const emoji = phase === "end" ? this.doneEmoji : (this.abortEmoji || "THINKING");
        try { await this.client.im.messageReaction.create({ path: { message_id: messageId }, data: { reaction_type: { emoji_type: emoji } } }); } catch {}
        return true;
      }
    } catch (e) { console.error("[feishu] react 异常:", e.message); return false; }
    return false;
  }
  stop() { try { if (this.ws && this.ws.close) this.ws.close(); } catch {} }
}
module.exports = FeishuChannel;
