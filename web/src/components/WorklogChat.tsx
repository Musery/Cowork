import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Turn, WorklogSession } from "../types";

function TurnView({ x }: { x: Turn }) {
  if (x.role === "user") return <div className="msg me"><div className="bubble">{x.text}</div></div>;
  if (x.role === "assistant") return <div className="msg bot"><div className="ava">🤖</div><div className="bubble">{x.text}</div></div>;
  if (x.role === "reasoning") return <details className="proc proc-reason"><summary>🧠 思考过程</summary><div className="proc-text">{x.text}</div></details>;
  return <details className="proc proc-tool"><summary>🔧 工具 · {x.tool}</summary><div className="proc-text mono">{JSON.stringify(x.args || "")}</div></details>;
}

export default function WorklogChat({ name }: { name: string }) {
  const [logs, setLogs] = useState<WorklogSession[]>([]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true); // 仅当用户本就在底部时才自动跟随最新，避免上翻被拽回
  useEffect(() => {
    let alive = true;
    const load = async () => { const d = await api.worklog(name); if (alive) setLogs(d.logs || []); };
    load(); const t = setInterval(load, 5000); return () => { alive = false; clearInterval(t); };
  }, [name]);
  useEffect(() => { const el = bodyRef.current; if (el && stickRef.current) el.scrollTop = el.scrollHeight; }, [logs]);
  const total = logs.reduce((n, s) => n + s.turns.length, 0);

  return (
    <div className="chat">
      <div className="chat-head"><span style={{ fontSize: 20 }}>🤖</span><div><b>{name}</b><div style={{ fontSize: 12, color: "#94a0b1" }}>{total ? total + " 个步骤 · " + logs.length + " 个会话" : "暂无对话"}</div></div></div>
      <div style={{ padding: "8px 18px", fontSize: 12, color: "#d97706", background: "#fff7e6", borderBottom: "1px solid #e6eaf1" }}>💡 🤔/✅ 处理状态需在飞书开放平台为本应用开启「添加表情回复」权限并发版后才会显示</div>
      <div className="chat-body" ref={bodyRef} onScroll={() => { const el = bodyRef.current; if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; }}>
        {!total && <div style={{ textAlign: "center", color: "#94a0b1", padding: 40 }}>还没有对话。员工上岗后在群里 @ 它，对话与 🧠 思考会实时显示在这里。</div>}
        {logs.map((s, i) => (
          <div key={s.sessionId || i} style={{ display: "contents" }}>
            <div className="chat-sep">{s.lastTs ? new Date(s.lastTs).toLocaleString() : "会话"} ···{s.chatId?.slice(-6)}</div>
            {s.turns.map((t, j) => <TurnView key={j} x={t} />)}
          </div>
        ))}
      </div>
    </div>
  );
}
