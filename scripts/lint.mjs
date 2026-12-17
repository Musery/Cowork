// 零依赖语法校验：对全部 .js / .cjs 跑 node --check。任一失败即以非 0 退出。
import { readdirSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { spawnSync } from "node:child_process";

const SKIP = new Set(["node_modules", ".git", "dist", "edge-profile", ".cowork-profile", "_archive", ".codex"]);
function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (SKIP.has(e)) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if ([".js", ".cjs", ".mjs"].includes(extname(e))) out.push(p);
  }
  return out;
}

const files = walk(process.cwd()).sort();
let fail = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf-8" });
  if (r.status !== 0) { fail++; console.error("✗ " + f + "\n" + (r.stderr || "").trim()); }
}
console.log(fail ? `\n✗ ${fail}/${files.length} 个文件语法校验失败` : `✓ ${files.length} 个文件语法校验通过`);
process.exit(fail ? 1 : 0);
