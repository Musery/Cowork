// 持久化层：会话映射 + 历史落库 + 同事转发收件箱，平台无关。
const fs = require("fs"), path = require("path");
function createStore(botDir) {
  const STATE = path.join(botDir, "chat-sessions.json");
  const HISTORY = path.join(botDir, "history.jsonl");
  const INBOX = path.join(botDir, "inbox.jsonl");
  const MEMORY = path.join(botDir, "memory.jsonl");
  const MAX_MEMORY = 500; // 记忆上限：超过则丢弃最旧，防止文件无限增长
  let map = (() => { try { return JSON.parse(fs.readFileSync(STATE, "utf-8")); } catch { return {}; } })();
  const save = () => { try { fs.writeFileSync(STATE, JSON.stringify(map, null, 2)); } catch {} };
  function readMemory(limit = 80) {
    try { return fs.readFileSync(MEMORY, "utf-8").split("\n").filter(Boolean).slice(-limit).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
  }
  function appendMemory(items) {
    let added = 0;
    try {
      const have = new Set(readMemory(10000).map(m => m.note));
      const arr = Array.isArray(items) ? items : [items];
      const lines = [];
      for (const it of arr) { const note = String((it && it.note) || "").trim(); if (!note || have.has(note)) continue; have.add(note); lines.push(JSON.stringify({ type: (it && it.type) || "note", note, ts: new Date().toISOString() })); added++; }
      if (lines.length) fs.appendFileSync(MEMORY, lines.join("\n") + "\n");
      const all = fs.readFileSync(MEMORY, "utf-8").split("\n").filter(Boolean);
      if (all.length > MAX_MEMORY) fs.writeFileSync(MEMORY, all.slice(-MAX_MEMORY).join("\n") + "\n"); // 容量治理：保留最新 MAX_MEMORY 条
    } catch (e) { console.error("store.memory:", e.message); }
    return added;
  }
  return {
    readMemory,
    appendMemory,
    getSid: chatId => map[chatId] || null,
    setSid: (chatId, sid) => { map[chatId] = sid; save(); },
    clearSid: chatId => { delete map[chatId]; save(); },
    record: rec => { try { fs.appendFileSync(HISTORY, JSON.stringify(rec) + "\n"); } catch (e) { console.error("store.record:", e.message); } },
    history: (limit = 200) => { try { return fs.readFileSync(HISTORY, "utf-8").split("\n").filter(Boolean).slice(-limit).reverse().map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } },
    // 同事转发：追加到收件箱
    appendInbox: rec => { try { fs.appendFileSync(INBOX, JSON.stringify(rec) + "\n"); return true; } catch (e) { console.error("inbox.append:", e.message); return false; } },
    // 取出并清空收件箱（原子 rename，避免丢写）
    drainInbox: () => {
      const proc = INBOX + ".proc"; let items = [];
      try {
        if (!fs.existsSync(INBOX)) return items;
        fs.renameSync(INBOX, proc);
        items = fs.readFileSync(proc, "utf-8").split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
        fs.unlinkSync(proc);
      } catch (e) { try { if (fs.existsSync(proc)) fs.unlinkSync(proc); } catch {} }
      return items;
    }
  };
}
module.exports = { createStore };
