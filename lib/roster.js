// 花名册：扫描所有员工目录，供群内 @ 转发匹配同事。
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const SKIP = ["admin", "lib", "_runtime", "_probe", "_archive"];
let _cache = { ts: 0, list: [] };
const CACHE_TTL = 1500; // 花名册短缓存：避免每条消息都全量读盘；增删员工 1.5s 内自动生效
function listEmployees() {
  const now = Date.now();
  if (now - _cache.ts < CACHE_TTL) return _cache.list;
  const out = [];
  let es; try { es = fs.readdirSync(ROOT, { withFileTypes: true }); } catch { return out; }
  for (const e of es) {
    if (!e.isDirectory() || SKIP.includes(e.name) || e.name.startsWith(".")) continue;
    const bj = path.join(ROOT, e.name, "bridge.json");
    if (!fs.existsSync(bj)) continue;
    let c = {}; try { c = JSON.parse(fs.readFileSync(bj, "utf-8")); } catch {}
    out.push({ name: e.name, role: c.role || "", dir: path.join(ROOT, e.name) });
  }
  _cache = { ts: now, list: out };
  return out;
}
module.exports = { listEmployees, ROOT };
