// 轻量 Markdown 渲染（无第三方依赖，React 节点拼接防注入）：标题/加粗/斜体/行内码/代码块/链接/列表/引用/分隔线。
import { Fragment } from "react";
import type { ReactNode } from "react";

let key = 0;
const k = () => "md" + key++;

// 行内解析：`code`、**bold**、*italic*、[text](url)
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let s = String(text);
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\([^)]+\))/g;
  let m: RegExpExecArray | null;
  let last = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("`")) out.push(<code key={k()} className="md-code">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("**")) out.push(<strong key={k()}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("[")) {
      const mm = /\[([^\]]+)\]\(([^)]+)\)/.exec(tok);
      if (mm) out.push(<a key={k()} href={mm[2]} target="_blank" rel="noreferrer">{mm[1]}</a>);
      else out.push(tok);
    } else out.push(<em key={k()}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

export default function Markdown({ text }: { text: string }) {
  const lines = String(text ?? "").split("\n");
  const nodes: ReactNode[] = [];
  let i = 0;
  const listStack: { tag: "ul" | "ol"; items: ReactNode[] }[] = [];
  const flushLists = () => { while (listStack.length) { const l = listStack.pop()!; nodes.push(<l.tag key={k()} className="md-list">{l.items}</l.tag>); } };
  while (i < lines.length) {
    const line = lines[i];
    // 代码块 ```
    if (/^```/.test(line.trim())) {
      flushLists();
      const lang = line.trim().slice(3);
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) { code.push(lines[i]); i++; }
      i++; // 跳过结束 ```
      nodes.push(<pre key={k()} className={"md-pre" + (lang ? " lang-" + lang : "")}><code>{code.join("\n")}</code></pre>);
      continue;
    }
    // 分隔线
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushLists(); nodes.push(<hr key={k()} className="md-hr" />); i++; continue; }
    // 标题
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { flushLists(); const lvl = h[1].length; const Tag = ("h" + lvl) as any; nodes.push(<Tag key={k()} className={"md-h md-h" + lvl}>{inline(h[2])}</Tag>); i++; continue; }
    // 引用
    const bq = /^\s*>\s?(.*)$/.exec(line);
    if (bq) { flushLists(); nodes.push(<blockquote key={k()} className="md-quote">{inline(bq[1])}</blockquote>); i++; continue; }
    // 无序列表
    const ul = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (ul) { const indent = ul[1].length; if (!listStack.length || listStack[listStack.length - 1].tag !== "ul") { if (listStack.length) flushLists(); listStack.push({ tag: "ul", items: [] }); } listStack[listStack.length - 1].items.push(<li key={k()} className={"md-li md-li-d" + indent}>{inline(ul[2])}</li>); i++; continue; }
    // 有序列表
    const ol = /^(\s*)\d+[.)]\s+(.*)$/.exec(line);
    if (ol) { const indent = ol[1].length; if (!listStack.length || listStack[listStack.length - 1].tag !== "ol") { if (listStack.length) flushLists(); listStack.push({ tag: "ol", items: [] }); } listStack[listStack.length - 1].items.push(<li key={k()} className={"md-li md-li-d" + indent}>{inline(ol[2])}</li>); i++; continue; }
    // 空行：结束当前列表
    if (!line.trim()) { flushLists(); i++; continue; }
    // 普通段落
    flushLists();
    nodes.push(<p key={k()} className="md-p">{inline(line)}</p>);
    i++;
  }
  flushLists();
  return <div className="md">{nodes}</div>;
}
