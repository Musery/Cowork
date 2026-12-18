// MCP OAuth 2.1 内置流程：服务发现 + 动态注册(DCR) + PKCE + 回调换令牌；令牌持久化，支持自动刷新与 tools 连通性探测。
const crypto = require("node:crypto"), http = require("node:http");
const capabilities = require("../lib/capabilities");

const pending = {}, done = {}, TTL = 5 * 60 * 1000;
const b64url = b => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const newVerifier = () => b64url(crypto.randomBytes(32));
const challenge = v => b64url(crypto.createHash("sha256").update(v).digest());
const newSecret = () => crypto.randomBytes(16).toString("base64url");

// 把令牌写入 mcp.oauth 并同步成 Authorization 头（下次上岗写进 config.toml）。
function persist(id, tok) {
  const d = capabilities.load(); const m = d.mcps.find(x => x.id === id); if (!m) return;
  m.oauth = tok;
  m.headers = Object.assign({}, m.headers || {}, { Authorization: "Bearer " + tok.access_token });
  m.authMode = "token"; capabilities.save(d);
}
async function postForm(url, params) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error((j && (j.error_description || j.error)) || ("HTTP " + r.status));
  if (!j.access_token) throw new Error("令牌响应缺少 access_token");
  return { access_token: j.access_token, refresh_token: j.refresh_token || null, scope: j.scope || null, expires_at: j.expires_in ? Date.now() + j.expires_in * 1000 : null };
}
async function tryPath(iu, p) { try { const r = await fetch(iu.origin + p); return r.ok ? await r.json() : null; } catch { return null; } }
async function discover(url) {
  const u = new URL(url);
  const tryJson = async p => { try { const r = await fetch(u.origin + p); if (r.ok) return await r.json(); } catch { return null; } };
  const pr = await tryJson("/.well-known/oauth-protected-resource" + u.pathname) || await tryJson("/.well-known/oauth-protected-resource");
  const issuers = (pr && pr.authorization_servers) || [u.origin];
  const scope = pr && Array.isArray(pr.scopes_supported) ? pr.scopes_supported[0] : undefined;
  for (const issRaw of issuers) {
    const iss = String(issRaw).replace(/\/$/, ""); const iu = new URL(iss);
    const md = await tryPath(iu, "/.well-known/oauth-authorization-server" + iu.pathname)
      || (iu.pathname !== "/" ? await tryPath(iu, "/.well-known/oauth-authorization-server") : null)
      || await tryPath(iu, "/.well-known/openid-configuration");
    if (md && md.authorization_endpoint && md.token_endpoint) return { issuer: iss, scope, md };
  }
  throw new Error("未能发现可用的授权服务器元数据");
}
async function register(md, redirectUri) {
  if (!md.registration_endpoint) return { client_id: "codex" };
  try {
    const r = await fetch(md.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      client_name: "Cowork", redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"], token_endpoint_auth_method: "none" }) });
    const j = await r.json(); if (j && j.client_id) return j;
  } catch {}
  return { client_id: "codex" };
}

async function start(mcp) {
  const { md, scope } = await discover(mcp.url);
  const port = await new Promise((resolve, reject) => { const s = http.createServer(); s.on("error", reject); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const redirectUri = "http://127.0.0.1:" + port + "/callback";
  const { client_id } = await register(md, redirectUri);
  const verifier = newVerifier(), state = newSecret();
  const au = new URL(md.authorization_endpoint);
  au.searchParams.set("response_type", "code"); au.searchParams.set("client_id", client_id);
  au.searchParams.set("redirect_uri", redirectUri); au.searchParams.set("state", state);
  au.searchParams.set("code_challenge", challenge(verifier)); au.searchParams.set("code_challenge_method", "S256");
  if (scope) au.searchParams.set("scope", scope);
  au.searchParams.set("resource", mcp.url);
  const onDone = async (code, e) => {
    if (e) return void (done[mcp.id] = { status: "error", error: e });
    try {
      const tok = await postForm(md.token_endpoint, { grant_type: "authorization_code", code, client_id, redirect_uri: redirectUri, code_verifier: verifier, resource: mcp.url });
      tok.token_endpoint = md.token_endpoint; tok.client_id = client_id; persist(mcp.id, tok);
      done[mcp.id] = { status: "authorized" };
    } catch (ex) { done[mcp.id] = { status: "error", error: "换取令牌失败：" + ex.message }; }
  };
  const srv = http.createServer((req, res) => {
    const q = new URL(req.url, "http://127.0.0.1");
    if (q.pathname !== "/callback") { res.writeHead(404); res.end(); return; }
    const st = q.searchParams.get("state"), code = q.searchParams.get("code"), e = q.searchParams.get("error");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end("<h3 style=\x27font-family:sans-serif\x27>✅ 授权完成，可关闭此窗口返回管理台</h3>");
    srv.close(); delete pending[st];
    if (e) return void (done[mcp.id] = { status: "error", error: "授权被拒绝：" + e });
    if (!code) return void (done[mcp.id] = { status: "error", error: "回调未携带 code" });
    onDone(code, null);
  });
  srv.listen(port, "127.0.0.1");
  for (const k of Object.keys(pending)) if (pending[k].id === mcp.id) { try { pending[k].close(); } catch (e) {} delete pending[k]; }
  pending[state] = { id: mcp.id, t: Date.now(), close: function () { try { srv.close(); } catch (e) {} } }; done[mcp.id] = { status: "pending" };
  setTimeout(() => { delete pending[state]; if (done[mcp.id] && done[mcp.id].status === "pending") done[mcp.id] = { status: "error", error: "授权超时未完成" }; try { srv.close(); } catch {} }, TTL);
  return { authorizeUrl: au.toString() };
}

// 取一个有效 access_token：优先用 oauth 令牌（过期则自动刷新并落盘）；无 oauth 则回退到手填的 Authorization 头。
async function validToken(id) {
  const m = capabilities.get(id); const tok = m && m.oauth;
  if (!tok || !tok.access_token) {
    const hdr = m && m.headers && m.headers.Authorization;
    if (hdr) return String(hdr).replace(/^Bearer\s+/i, "");
    throw new Error("尚未授权");
  }
  const soon = tok.expires_at && Date.now() > tok.expires_at - 60000;
  if (!soon) return tok.access_token;
  if (!tok.refresh_token) throw new Error("令牌已过期且无刷新令牌，请重新授权");
  const nt = await postForm(tok.token_endpoint, { grant_type: "refresh_token", refresh_token: tok.refresh_token, client_id: tok.client_id || "codex" });
  nt.token_endpoint = tok.token_endpoint; nt.client_id = tok.client_id; persist(id, nt);
  return nt.access_token;
}
// 每日刷新所有带 refresh_token 的 MCP（由 server 定时调用）。
async function refreshAll() {
  const d = capabilities.load(); let n = 0;
  for (const m of d.mcps) { if (!m.oauth || !m.oauth.refresh_token) continue; try { await validToken(m.id); n++; } catch (e) { console.error("[oauth-refresh] " + m.id + ": " + e.message); } }
  return n;
}
// 用有效令牌走 streamable HTTP：initialize → tools/list，返回工具列表（即"已登录"证明）。
async function listTools(id) {
  const m = capabilities.get(id); if (!m || !m.url) throw new Error("MCP 不存在");
  const at = await validToken(id);
  const H = { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: "Bearer " + at };
  const ir = await fetch(m.url, { method: "POST", headers: Object.assign({}, H, { "mcp-protocol-version": "2025-06-18" }), body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Cowork", version: "1.0" } } }) });
  if (ir.status === 401) throw new Error("令牌无效，需要重新授权");
  const sess = ir.headers.get("mcp-session-id");
  let url = m.url;
  if (sess) {
    await fetch(url, { method: "POST", headers: Object.assign({}, H, { "mcp-session-id": sess }), body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }).catch(() => {});
    const tr = await fetch(url, { method: "POST", headers: Object.assign({}, H, { "mcp-session-id": sess }), body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) });
    if (tr.status === 401) throw new Error("令牌无效，需要重新授权");
    return cacheTools(id, parseTools(await tr.text()));
  }
  const tr = await fetch(url, { method: "POST", headers: H, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) });
  if (tr.status === 401) throw new Error("令牌无效，需要重新授权");
  return cacheTools(id, parseTools(await tr.text()));
}
// 拉取成功后缓存工具名到 mcp.toolNames（供 bot 注入对话上下文），失败静默。
function cacheTools(id, tools) {
  try { const d = capabilities.load(); const m = d.mcps.find(x => x.id === id); if (m) { m.toolNames = (tools || []).map(t => t.name).filter(Boolean); capabilities.save(d); } } catch {}
  return tools;
}
// 兼容 application/json 与 text/event-stream（SSE: data: {...}）两种响应体。
function parseTools(text) {
  let body = String(text).trim();
  const dm = body.match(/^data:\s*(.+)$/m); if (dm && !body.startsWith("{")) body = dm[1];
  try { const j = JSON.parse(body); return (j.result && j.result.tools) || []; } catch { return []; }
}
// 兜底清扫：移除超过 TTL 仍未完成的 pending 授权（关闭其回调端口），防止反复发起累积。
setInterval(function () { const now = Date.now(); for (const k of Object.keys(pending)) { if (now - pending[k].t > TTL) { try { pending[k].close(); } catch (e) {} delete pending[k]; } } }, 60000).unref();

function status(id) {
  const m = capabilities.get(id); const tok = m && m.oauth;
  if (done[id] && done[id].status === "pending") return done[id];
  if (!tok || !tok.access_token) return { status: "none" };
  const expired = tok.expires_at && Date.now() > tok.expires_at;
  return { status: expired ? "expired" : "authorized", expires_at: tok.expires_at, canRefresh: !!tok.refresh_token };
}
module.exports = { start, status, validToken, refreshAll, listTools, persist };
