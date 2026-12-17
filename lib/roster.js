// 花名册：扫描所有员工目录，供群内 @ 转发匹配同事。
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const SKIP = ["admin", "lib", "_runtime", "_probe", "_archive"];
function listEmployees() {
  const out = [];
  let es; try { es = fs.readdirSync(ROOT, { withFileTypes: true }); } catch { return out; }
  for (const e of es) {
    if (!e.isDirectory() || SKIP.includes(e.name) || e.name.startsWith(".")) continue;
    const bj = path.join(ROOT, e.name, "bridge.json");
    if (!fs.existsSync(bj)) continue;
    let c = {}; try { c = JSON.parse(fs.readFileSync(bj, "utf-8")); } catch {}
    out.push({ name: e.name, role: c.role || "", dir: path.join(ROOT, e.name) });
  }
  return out;
}
module.exports = { listEmployees, ROOT };
