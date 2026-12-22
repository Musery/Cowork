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
  // 启用了 MCP 即需联网取数：workspace-write 沙箱默认禁网，故为该员工放开网络。
  // 仅作用于确有 MCP 的员工（无 MCP 不写此段，保持沙箱默认安全），不改 sandbox_mode、不用 danger-full-access。
  out += "[sandbox_workspace_write]\nnetwork_access = true\n\n";
  for (const m of sel) {
    out += `[mcp_servers.${m.id}]\n`;
    // 用户主动启用的 MCP 视为受信：自动批准其工具调用，否则 headless 下 approval_policy=never 会拦截所有取数等调用。
    out += `default_tools_approval_mode = \"approve\"\n`;
    if (m.url) {
      out += `url = ${JSON.stringify(m.url)}\n`;
      const hasBearer = m.headers && m.headers.Authorization; // 已有 Bearer 头则走静态令牌，不再声明 auth=oauth
      if (m.auth && !hasBearer) out += `auth = ${JSON.stringify(m.auth)}\n`;
      if (m.headers && Object.keys(m.headers).length) { out += `\n[mcp_servers.${m.id}.http_headers]\n`; for (const [k, v] of Object.entries(m.headers)) out += `${k} = ${JSON.stringify(v)}\n`; }
    } else {
      out += `command = ${JSON.stringify(m.command)}\n`;
      if (m.args && m.args.length) out += `args = ${JSON.stringify(m.args)}\n`;
      if (m.env && Object.keys(m.env).length) { out += `\n[mcp_servers.${m.id}.env]\n`; for (const [k, v] of Object.entries(m.env)) out += `${k} = ${JSON.stringify(v)}\n`; }
    }
    out += "\n";
  }
  return out;
}
// 扫描技能目录，返回 {id,name,description,content,dir,scope}。
// dirs 缺省为全局 ~/.codex/skills；可传 [{base,scope}] 合并多个来源（如某员工的项目级技能）。
// 同名 id 以先出现者为准（调用方按“本员工优先、全局兜底”的顺序传入即可）。
function scanSkills(dirs) {
  const sources = (Array.isArray(dirs) && dirs.length) ? dirs : [{ base: SKILLS_DIR, scope: "全局" }];
  const out = []; const seen = new Set();
  for (const src of sources) {
    let es; try { es = fs.readdirSync(src.base, { withFileTypes: true }); } catch { continue; }
    for (const e of es) {
      if (!e.isDirectory() || e.name.startsWith(".") || seen.has(e.name)) continue;
      const dir = path.join(src.base, e.name), md = path.join(dir, "SKILL.md");
      let description = "", content = "";
      if (fs.existsSync(md)) {
        content = fs.readFileSync(md, "utf8");
        const m = content.match(/^description:\s*(.+)$/m); if (m) description = m[1].trim().slice(0, 140);
      }
      seen.add(e.name);
      out.push({ id: e.name, name: e.name, description, content, dir, scope: src.scope || "全局" });
    }
  }
  return out;
}
function listSkillsFor(codexCwd) {
  const order = [{ base: path.join(codexCwd || "", ".codex", "skills"), scope: "本员工" }, { base: path.join(SKILLS_DIR), scope: "全局" }].filter(d => d.base);
  return scanSkills(order);
}
function defaultSkillMd(id) { return "---\nname: " + id + "\ndescription: 自定义数字员工技能\n---\n\n# " + id + "\n\n## 何时使用\n（描述触发场景）\n\n## 步骤\n1. …\n"; }
// baseDir 缺省为全局 ~/.codex/skills（管理台手动新增，全员共享）；
// 传入员工目录则实现员工级技能隔离（自学沉淀写入本员工 .codex/skills，Codex 以项目级自动发现并与全局合并）。
function addSkill(id, content, baseDir) {
  if (!id || /[\\/:*?"<>|]/.test(id)) throw new Error("skill id 非法");
  const dir = path.join(baseDir || SKILLS_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), content || defaultSkillMd(id));
  return dir;
}
// 删除技能：校验 id 合法且目标目录确含 SKILL.md（防越权/误删），删除整个技能目录。返回 true/false。
function removeSkill(id, baseDir) {
  if (!id || id === "." || id === ".." || /[\\\/:*?"<>|]/.test(id) || id.includes("..")) return false;
  const dir = path.join(baseDir || SKILLS_DIR, id);
  if (!fs.existsSync(path.join(dir, "SKILL.md"))) return false;
  try { fs.rmSync(dir, { recursive: true, force: true }); return true; } catch { return false; }
}

module.exports = { load, save, get, buildMcpToml, CAP, scanSkills, addSkill, removeSkill, SKILLS_DIR, listSkillsFor };
