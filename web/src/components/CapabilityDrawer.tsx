import { useEffect, useState } from "react";
import { Drawer, Table, Button, Space, Modal, Form, Input, Select, App as AntApp, Popconfirm, Tag, Typography, Popover } from "antd";
import { api } from "../api";
import type { Capabilities, Mcp } from "../types";

type AuthMode = "token" | "oauth";
type Probe = { loading?: boolean; loggedIn?: boolean; tools?: any[]; status?: string };

export default function CapabilityDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = AntApp.useApp();
  const [caps, setCaps] = useState<Capabilities>({ mcps: [], skills: [] });
  const [editing, setEditing] = useState<Mcp | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [probe, setProbe] = useState<Record<string, Probe>>({});
  const [viewSkill, setViewSkill] = useState<any | null>(null);
  const [form] = Form.useForm();
  const mode: AuthMode = Form.useWatch("mode", form) || "token";

  const load = async () => { const c = await api.capabilities(); setCaps(c); ((c.mcps || []) as Mcp[]).filter((m: Mcp) => m.url).forEach((m: Mcp) => checkTools(m.id)); };
  useEffect(() => { if (open) load(); }, [open]);
  const saveAll = async (next: Capabilities) => { await api.saveCapabilities(next); setCaps(next); };

  // 鉴权成功后访问 MCP 的 tools/list：成功=已登录，并拿到工具列表。
  const checkTools = async (id: string) => {
    setProbe(p => ({ ...p, [id]: { loading: true } }));
    try { const r = await api.mcpTools(id); setProbe(p => ({ ...p, [id]: { loggedIn: !!r.logged_in, tools: r.tools || [], status: r.logged_in ? "authorized" : "unauthorized" } })); }
    catch { setProbe(p => ({ ...p, [id]: { loggedIn: false, status: "unauthorized" } })); }
  };

  const openAdd = () => { setIsNew(true); setEditing({ id: "", type: "stdio" }); form.resetFields(); form.setFieldsValue({ type: "stdio", mode: "token" }); };
  const openEdit = (m: Mcp) => {
    setIsNew(false); setEditing(m);
    const auth = (m.headers && m.headers.Authorization) || "";
    form.setFieldsValue({ ...m, mode: m.authMode === "oauth" || m.auth === "oauth" ? "oauth" : "token", args: (m.args || []).join(" "), token: auth.replace(/^Bearer\s+/i, "") });
  };

  const submit = async () => {
    const v = await form.validateFields();
    const mcp: Mcp = {
      id: v.id, label: v.label, type: v.type, url: v.url, command: v.command,
      args: v.args ? String(v.args).split(/\s+/).filter(Boolean) : [], desc: v.desc,
      authMode: v.type === "http" ? v.mode : undefined,
      auth: v.type === "http" && v.mode === "oauth" ? "oauth" : undefined,
      headers: v.type === "http" && v.mode === "token" && v.token ? { Authorization: authValue(v.token) } : undefined,
    };
    const mcps = isNew ? [...caps.mcps, mcp] : caps.mcps.map(x => x.id === (editing as Mcp).id ? mcp : x);
    await saveAll({ ...caps, mcps }); message.success("已保存能力"); setEditing(null);
  };
  const remove = async (id: string) => { await saveAll({ ...caps, mcps: caps.mcps.filter(x => x.id !== id) }); message.success("已删除"); };
  const removeSkill = async (id: string) => { try { await api.deleteGlobalSkill(id); message.success("已删除技能：" + id); load(); } catch (e) { message.error("删除失败：" + ((e as any)?.message || e)); } };

  const doOauth = async (id: string) => {
    try {
      const r = await api.oauthLogin(id);
      if (!r.authorizeUrl) { message.error("未拿到授权地址"); return; }
      window.open(r.authorizeUrl, "_blank", "noopener");
      message.info("已打开授权页，请在浏览器完成登录…");
      await pollOauth(id);
    } catch (e: any) { message.error(e.message || "授权失败"); }
  };
  const pollOauth = async (id: string) => {
    const key = "oauth-" + id;
    message.loading({ content: "等待授权完成…", key, duration: 0 });
    for (let i = 0; i < 150; i++) {
      await new Promise(r => setTimeout(r, 2000));
      let st: any; try { st = await api.oauthStatus(id); } catch { continue; }
      if (st.status === "authorized") { message.success({ content: "授权成功，已自动登录", key }); await load(); return; }
      if (st.status === "error") { message.error({ content: "授权失败：" + (st.error || ""), key }); return; }
    }
    message.warning({ content: "授权超时，请重试", key });
  };

  const statusCell = (r: Mcp) => {
    if (!r.url) return <Typography.Text type="secondary">—</Typography.Text>;
    const p = probe[r.id];
    if (!p || p.loading) return <Tag>检测中…</Tag>;
    if (p.loggedIn) return <Space size={4}><Tag color="green">已登录</Tag>{p.tools && p.tools.length > 0 && (
      <Popover title={"工具 (" + p.tools.length + ")"} content={<div style={{ maxWidth: 360, maxHeight: 280, overflow: "auto" }}>{p.tools.map((t: any, i: number) => <div key={i} style={{ marginBottom: 6 }}><code>{t.name}</code>{t.description && <div style={{ fontSize: 12, color: "#5b6675" }}>{String(t.description).slice(0, 120)}</div>}</div>)}{!p.tools.length && "无"}</div>}>
        <Tag color="blue" style={{ cursor: "pointer" }}>{p.tools.length} 个工具</Tag>
      </Popover>)}</Space>;
    return <Space size={4}><Tag color="red">未登录</Tag><Button size="small" type="link" style={{ padding: 0 }} onClick={() => doOauth(r.id)}>去授权</Button></Space>;
  };

  return (
    <Drawer open={open} onClose={onClose} width={760} title="🧩 能力库 · MCP" extra={<Button type="primary" onClick={openAdd}>＋ 新增 MCP</Button>}>
      <Typography.Paragraph type="secondary">统一管理 MCP，数字员工在「岗位档案」里按需启用，上岗时自动注入其 Codex 配置。</Typography.Paragraph>
      <Table rowKey="id" dataSource={caps.mcps} pagination={false} locale={{ emptyText: "还没有 MCP，点右上角新增" }} columns={[
        { title: "ID", dataIndex: "id", render: (v) => <code>{v}</code> },
        { title: "名称", dataIndex: "label" },
        { title: "类型", dataIndex: "type", width: 90, render: (v) => <Tag>{v || "stdio"}</Tag> },
        { title: "登录状态", width: 180, render: (_, r: Mcp) => statusCell(r) },
        { title: "操作", render: (_, r: Mcp) => <Space wrap>
          <Button size="small" onClick={() => openEdit(r)}>编辑</Button>
          {r.url && <Button size="small" onClick={() => checkTools(r.id)}>刷新状态</Button>}
          <Popconfirm title="删除？" onConfirm={() => remove(r.id)}><Button size="small" danger>删除</Button></Popconfirm>
        </Space> },
      ]} />
      <Typography.Title level={5} style={{ marginTop: 24 }}>🧩 Skill 技能（全局共享 · 删除影响所有员工）</Typography.Title>
      <Space wrap>{(caps.skills || []).map((s: any) => <Tag key={s.id} style={{cursor:"pointer"}} onClick={() => setViewSkill(s)} title="点击查看内容">{s.name || s.id} 🔍<Popconfirm title={"删除全局技能「" + (s.name||s.id) + "」？"} description="全局技能被所有数字员工共享，删除后全员不可用，确认？" okText="确认删除" okButtonProps={{danger:true}} cancelText="取消" onConfirm={() => removeSkill(s.id)}><span style={{marginLeft:6,color:"#ff4d4f"}} onClick={(e)=>e.stopPropagation()}>✕</span></Popconfirm></Tag>)}{!(caps.skills || []).length && <Typography.Text type="secondary">暂无 Skill（由 ~/.codex/skills 扫描）</Typography.Text>}</Space>

      <Modal open={!!editing} title={isNew ? "新增 MCP" : "编辑 MCP"} onCancel={() => setEditing(null)} onOk={submit} okText="保存" width={520} destroyOnClose>
        <Form form={form} layout="vertical">
          <Form.Item name="id" label="ID（英文，唯一）" rules={[{ required: true }]}><Input placeholder="my-mcp" disabled={!isNew} /></Form.Item>
          <Form.Item name="label" label="名称"><Input placeholder="示例数据服务" /></Form.Item>
          <Form.Item name="type" label="类型"><Select options={[{ value: "stdio", label: "stdio · 本地命令" }, { value: "http", label: "http · 远程 URL" }]} /></Form.Item>
          <Form.Item noStyle shouldUpdate={(p, c) => p.type !== c.type}>{({ getFieldValue }) => getFieldValue("type") === "http" ? (
            <>
              <Form.Item name="url" label="URL" rules={[{ required: true }]}><Input placeholder="https://.../mcp" /></Form.Item>
              <Form.Item name="mode" label="鉴权方式">
                <Select options={[
                  { value: "oauth", label: "OAuth 2.1（浏览器授权 · 每日自动刷新）" },
                  { value: "token", label: "令牌 Token（手动粘贴）" },
                ]} />
              </Form.Item>
              {mode === "token" && (
                <Form.Item name="token" label="令牌" tooltip="登录后复制的 token 直接粘贴，保存时自动写成 Authorization: Bearer。">
                  <Input.TextArea rows={2} placeholder="sk-xxxx / Bearer sk-xxxx / 整行 Authorization: xxx" />
                </Form.Item>
              )}
              {mode === "oauth" && (
                <Typography.Paragraph type="secondary">保存后用「去授权 / 刷新状态」触发浏览器登录；完成后令牌自动回填，并每日自动刷新。登录成功状态列显示「已登录」及其工具数。</Typography.Paragraph>
              )}
            </>
          ) : (
            <>
              <Form.Item name="command" label="命令" rules={[{ required: true }]}><Input placeholder="node" /></Form.Item>
              <Form.Item name="args" label="参数 args（空格分隔）"><Input placeholder="server.js --port 8080" /></Form.Item>
            </>
          )}</Form.Item>
          <Form.Item name="desc" label="说明"><Input placeholder="这个能力做什么" /></Form.Item>
        </Form>
      </Modal>
      <Modal open={!!viewSkill} title={"技能内容 · " + (viewSkill?.name || "")} footer={<Button onClick={() => setViewSkill(null)}>关闭</Button>} width={720} onCancel={() => setViewSkill(null)}>
        <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 13, lineHeight: 1.6, background: "#f6f8fb", padding: 14, borderRadius: 8, maxHeight: "60vh", overflow: "auto" }}>{viewSkill?.content || "（无内容）"}</pre>
      </Modal>
    </Drawer>
  );
}

function authValue(raw: string): string {
  let t = raw.trim();
  const line = t.split("\n").map(x => x.trim()).find(x => /^authorization\b/i.test(x) || /^bearer\b/i.test(x)) || t;
  let m = line.match(/^authorization\s*[:=]\s*(.+)$/i); if (m) t = m[1].trim();
  m = t.match(/^bearer\s+(.+)$/i); if (m) return "Bearer " + m[1].trim();
  m = t.match(/"(?:access_token|token|api_?key|key)"\s*:\s*"([^"]+)"/i); if (m) { const v = m[1].trim(); return /^bearer\s/i.test(v) ? v : "Bearer " + v; }
  return "Bearer " + t.replace(/^Bearer\s+/i, "");
}
