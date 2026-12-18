// MCP OAuth 2.1 内置流程：服务发现 + 动态注册(DCR) + PKCE + 回调换令牌，全程仅用 Node 内置能力。
// 之所以自实现而非依赖 `codex mcp login`：后者只认全局配置、且对本机 IP 资源的元数据校验存在边界问题，
// 自实现可稳定打开授权页并把 access_token 自动回填为 MCP 的 Authorization 头。
const crypto = require("node:crypto"), http = require("node:http");

const pending = {};   // state -> { id, verifier, url, tokenUrl, clientId, res? }
const done = {};      // id    -> { status, error? }
const TTL = 5 * 60 * 1000;

const b64url = buf => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const newVerifier = () => b64url(crypto.randomBytes(32));
const challenge = v => b64url(crypto.createHash("sha256").update(v).digest());
const newSecret = () => crypto.randomBytes(16).toString("base64url");

// 发现：读受保护资源元数据拿 authorization_servers，再逐个解析授权服务器元数据（含带路径/根路径两种 RFC8414 形态）。
async function discover(url) {
  const u = new URL(url);
  const tryJson = async p => { try { const r = await fetch(u.origin + p); if (r.ok) return await r.json(); } catch {} return null; };
  let pr = await tryJson(`/.well-known/oauth-protected-resource${u.pathname}`) || await tryJson("/.well-known/oauth-protected-resource");
  const issuers = (pr && pr.authorization_servers) || [u.origin];
  const scope = pr && Array.isArray(pr.scopes_supported) ? pr.scopes_supported[0] : undefined;
  for (const issRaw of issuers) {
    const iss = String(issRaw).replace(/\/$/, "");
    const iu = new URL(iss);
    let md = await tryPath(iu, `/.well-known/oauth-authorization-server${iu.pathname}`)
      || (iu.pathname !== "/" ? await tryPath(iu, "/.well-known/oauth-authorization-server") : null)
      || await tryPath(iu, "/.well-known/openid-configuration");
    if (md && md.authorization_endpoint && md.token_endpoint) return { issuer: iss, scope, md };
  }
  throw new Error("未能发现可用的授权服务器元数据");
}
async function tryPath(iu, p) { try { const r = await fetch(iu.origin + p); return r.ok ? await r.json() : null; } catch { return null; } }

// 动态注册：拿 client_id（公开客户端，token_endpoint_auth=none，符合 MCP 规范）。
async function register(md, redirectUri) {
  if (!md.registration_endpoint) return { client_id: "codex" }; // 无注册端点时用常见默认
  try {
    const r = await fetch(md.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      client_name: "Cowork", redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"], token_endpoint_auth_method: "none" }) });
    const j = await r.json(); if (j && j.client_id) return j;
  } catch {}
  return { client_id: "codex" };
}

// 发起：发现 → 注册 → PKCE → 拉起授权页（回调端口动态，注册时用同一 redirect_uri）。
async function start(mcp) {
  const { md, scope } = await discover(mcp.url);
  const port = await new Promise((resolve, reject) => { const s = http.createServer(); s.on("error", reject); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const { client_id } = await register(md, redirectUri);
  const verifier = newVerifier(), state = newSecret();
  const au = new URL(md.authorization_endpoint);
  au.searchParams.set("response_type", "code"); au.searchParams.set("client_id", client_id);
  au.searchParams.set("redirect_uri", redirectUri); au.searchParams.set("state", state);
  au.searchParams.set("code_challenge", challenge(verifier)); au.searchParams.set("code_challenge_method", "S256");
  if (scope) au.searchParams.set("scope", scope);
  au.searchParams.set("resource", mcp.url);

  // 换 token 并回填
  const onDone = async (id, code, e) => {
    if (e) return void (done[id] = { status: "error", error: e });
    try {
      const body = new URLSearchParams({ grant_type: "authorization_code", code, client_id, redirect_uri: redirectUri, code_verifier: verifier, resource: mcp.url });
      const r = await fetch(md.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
      const j = await r.json();
      if (!j.access_token) throw new Error("令牌响应缺少 access_token");
      done[id] = { status: "authorized", accessToken: j.access_token, refreshToken: j.refresh_token };
    } catch (ex) { done[id] = { status: "error", error: "换取令牌失败：" + ex.message }; }
  };

  // 真正监听回调
  const srv = http.createServer((req, res) => {
    const q = new URL(req.url, "http://127.0.0.1");
    if (q.pathname !== "/callback") { res.writeHead(404); res.end(); return; }
    const st = q.searchParams.get("state"), code = q.searchParams.get("code"), e = q.searchParams.get("error");
    const p = pending[st];
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end("<h3 style='font-family:sans-serif'>✅ 授权完成，可关闭此窗口返回管理台</h3>");
    srv.close(); delete pending[st];
    if (e) return void (done[mcp.id] = { status: "error", error: "授权被拒绝：" + e });
    if (!code) return void (done[mcp.id] = { status: "error", error: "回调未携带 code" });
    onDone(mcp.id, code, null);
  });
  srv.listen(port, "127.0.0.1");
  pending[state] = { id: mcp.id };
  done[mcp.id] = { status: "pending" };
  setTimeout(() => { if (done[mcp.id] && done[mcp.id].status === "pending") done[mcp.id] = { status: "error", error: "授权超时未完成" }; srv.close(); }, TTL);

  return { authorizeUrl: au.toString() };
}

function status(id) { return done[id] || { status: "none" }; }
module.exports = { start, status };
