// 能力库：全局统一管理 MCP / Skill 定义；员工按需启用，上岗时生成其 .codex/config.toml
const fs = require("fs"), path = require("path"), os = require("os");
const SKILLS_DIR = path.join(os.homedir(), ".codex", "skills");
const CAP = path.join(__dirname, "..", "capabilities.json");
function load() { try { return JSON.parse(fs.readFileSync(CAP, "utf-8")); } catch { return { mcps: [], skills: [] }; } }
function save(d) { fs.writeFileSync(CAP, JSON.stringify(d, null, 2) + "\n"); return d; }
function get(id) { return load().mcps.find(m => m.id === id) || null; }
// 依据员工启用的 mcp id 列表，生成 Codex 项目级 [mcp_servers] TOML
function buildMcpToml(ids) {
  const all = load().mcps; const sel = all.filter(m => (ids || []).includes(m.id));
  if (!sel.length) return "";
  let out = "# 由「同事 Cowork」管理台按员工启用能力自动生成，请勿手改\n";
  for (const m of sel) {
    out += `[mcp_servers.${m.id}]\n`;
    if (m.url) {
      out += `url = ${JSON.stringify(m.url)}\n`;
      if (m.auth) out += `auth = ${JSON.stringify(m.auth)}\n`; // "oauth"(默认) / "chatgpt"
      if (m.bearerTokenEnvVar) out += `bearer_token_env_var = ${JSON.stringify(m.bearerTokenEnvVar)}\n`; // 令牌走环境变量（Codex 拒绝内联 bearer_token）
      if (m.headers && Object.keys(m.headers).length) { out += `\n[mcp_servers.${m.id}.http_headers]\n`; for (const [k, v] of Object.entries(m.headers)) out += `${k} = ${JSON.stringify(v)}\n`; }
      if (m.envHeaders && Object.keys(m.envHeaders).length) { out += `[mcp_servers.${m.id}.env_http_headers]\n`; for (const [k, v] of Object.entries(m.envHeaders)) out += `${k} = ${JSON.stringify(v)}\n`; }
    } else {
      out += `command = ${JSON.stringify(m.command)}\n`;
      if (m.args && m.args.length) out += `args = ${JSON.stringify(m.args)}\n`;
      if (m.env && Object.keys(m.env).length) { out += `\n[mcp_servers.${m.id}.env]\n`; for (const [k, v] of Object.entries(m.env)) out += `${k} = ${JSON.stringify(v)}\n`; }
    }
    out += "\n";
  }
  return out;
}
function scanSkills() {
  const out = [];
  let es; try { es = fs.readdirSync(SKILLS_DIR, { withFileTypes: true }); } catch { return out; }
  for (const e of es) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    const dir = path.join(SKILLS_DIR, e.name), md = path.join(dir, "SKILL.md");
    let description = "";
    if (fs.existsSync(md)) { const t = fs.readFileSync(md, "utf8"); const m = t.match(/^description:\s*(.+)$/m); if (m) description = m[1].trim().slice(0, 140); }
    out.push({ id: e.name, name: e.name, description, dir });
  }
  return out;
}
function defaultSkillMd(id) { return "---\nname: " + id + "\ndescription: 自定义数字员工技能\n---\n\n# " + id + "\n\n## 何时使用\n（描述触发场景）\n\n## 步骤\n1. …\n"; }
function addSkill(id, content) {
  if (!id || /[\\/:*?"<>|]/.test(id)) throw new Error("skill id 非法");
  const dir = path.join(SKILLS_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), content || defaultSkillMd(id));
  return dir;
}
module.exports = { load, save, get, buildMcpToml, CAP, scanSkills, addSkill, SKILLS_DIR };
