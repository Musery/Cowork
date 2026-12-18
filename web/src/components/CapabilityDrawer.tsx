import { useEffect, useState } from "react";
import { Drawer, Table, Button, Space, Modal, Form, Input, Select, App as AntApp, Popconfirm, Tag, Typography } from "antd";
import { api } from "../api";
import type { Capabilities, Mcp } from "../types";

type AuthMode = "token" | "oauth";
const isToken = (m: Mcp) => m.authMode === "token" || (m.headers && !!m.headers.Authorization);

export default function CapabilityDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = AntApp.useApp();
  const [caps, setCaps] = useState<Capabilities>({ mcps: [], skills: [] });
  const [editing, setEditing] = useState<Mcp | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [form] = Form.useForm();
  const mode: AuthMode = Form.useWatch("mode", form) || "token";

  const load = async () => setCaps(await api.capabilities());
  useEffect(() => { if (open) load(); }, [open]);
  const saveAll = async (next: Capabilities) => { await api.saveCapabilities(next); setCaps(next); };

  const openAdd = () => { setIsNew(true); setEditing({ id: "", type: "stdio" }); form.resetFields(); form.setFieldsValue({ type: "stdio", mode: "token" }); };
  const openEdit = (m: Mcp) => {
    setIsNew(false); setEditing(m);
    const auth = (m.headers && m.headers.Authorization) || "";
    form.setFieldsValue({
      ...m,
      mode: m.authMode === "oauth" || m.auth === "oauth" ? "oauth" : "token",
      args: (m.args || []).join(" "),
      token: auth.replace(/^Bearer\s+/i, ""),
    });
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

  const doOauth = async (id: string) => {
    try {
      const r = await api.oauthLogin(id);
      if (!r.authorizeUrl) { message.error('未拿到授权地址'); return; }
      window.open(r.authorizeUrl, '_blank', 'noopener');
      message.info('已打开授权页，请在浏览器完成登录…');
      await pollOauth(id);
    } catch (e: any) { message.error(e.message || '授权失败'); }
  };
  const pollOauth = async (id: string) => {
    const key = 'oauth-' + id;
    message.loading({ content: '等待授权完成…', key, duration: 0 });
    for (let i = 0; i < 150; i++) {
      await new Promise(r => setTimeout(r, 2000));
      let st: any; try { st = await api.oauthStatus(id); } catch { continue; }
      if (st.status === 'authorized') { message.success({ content: '授权成功，令牌已自动填充', key }); await load(); return; }
      if (st.status === 'error') { message.error({ content: '授权失败：' + (st.error || ''), key }); return; }
    }
    message.warning({ content: '授权超时，请重试', key });
  };

  return (
    <Drawer open={open} onClose={onClose} width={720} title="🧩 能力库 · MCP" extra={<Button type="primary" onClick={openAdd}>＋ 新增 MCP</Button>}>
      <Typography.Paragraph type="secondary">统一管理 MCP，数字员工在「岗位档案」里按需启用，上岗时自动注入其 Codex 配置。</Typography.Paragraph>
      <Table rowKey="id" dataSource={caps.mcps} pagination={false} locale={{ emptyText: "还没有 MCP，点右上角新增" }} columns={[
        { title: "ID", dataIndex: "id", render: (v) => <code>{v}</code> },
        { title: "名称", dataIndex: "label" },
        { title: "类型", dataIndex: "type", render: (v, r: Mcp) => <Space size={4}><Tag>{v || "stdio"}</Tag>{r.url && (r.authMode === "oauth" || r.auth === "oauth" ? <Tag color="blue">OAuth</Tag> : isToken(r) ? <Tag color="gold">Token</Tag> : <Tag>无鉴权</Tag>)}</Space> },
        { title: "命令 / URL", render: (_, r: Mcp) => <span style={{ fontSize: 12, color: "#5b6675" }}>{r.url || r.command}</span> },
        { title: "操作", render: (_, r: Mcp) => <Space wrap>
          <Button size="small" onClick={() => openEdit(r)}>编辑</Button>
          {r.url && (r.authMode === "oauth" || r.auth === "oauth") && <Button size="small" onClick={() => doOauth(r.id)}>OAuth 授权</Button>}
          <Popconfirm title="删除？" onConfirm={() => remove(r.id)}><Button size="small" danger>删除</Button></Popconfirm>
        </Space> },
      ]} />
      <Typography.Title level={5} style={{ marginTop: 24 }}>🧩 Skill 技能（全局共享，只读）</Typography.Title>
      <Space wrap>{(caps.skills || []).map((s: any) => <Tag key={s.id}>{s.name || s.id}</Tag>)}{!(caps.skills || []).length && <Typography.Text type="secondary">暂无 Skill（由 ~/.codex/skills 扫描）</Typography.Text>}</Space>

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
                  { value: "token", label: "令牌 Token（粘贴即自动加 Bearer）" },
                  { value: "oauth", label: "OAuth 2.1（浏览器授权）" },
                ]} />
              </Form.Item>
              {mode === "token" && (
                <Form.Item name="token" label="令牌" tooltip="登录后复制的 token 直接粘贴，保存时自动写成 Authorization: Bearer <token>。">
                  <Input.TextArea rows={2} placeholder="sk-xxxx / Bearer sk-xxxx / 整行 Authorization: xxx" />
                </Form.Item>
              )}
              {mode === "oauth" && (
                <Typography.Paragraph type="secondary">点该行「OAuth 授权」会打开登录页；完成登录后令牌自动回填为该 MCP 的 Authorization，无需手填。</Typography.Paragraph>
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
