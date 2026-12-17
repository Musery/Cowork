import { useEffect, useState } from "react";
import { Drawer, Table, Button, Space, Modal, Form, Input, Select, App as AntApp, Popconfirm, Tag, Typography } from "antd";
import { api } from "../api";
import type { Capabilities, Mcp } from "../types";

export default function CapabilityDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = AntApp.useApp();
  const [caps, setCaps] = useState<Capabilities>({ mcps: [], skills: [] });
  const [editing, setEditing] = useState<Mcp | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [form] = Form.useForm();

  const load = async () => setCaps(await api.capabilities());
  useEffect(() => { if (open) load(); }, [open]);

  const saveAll = async (next: Capabilities) => { await api.saveCapabilities(next); setCaps(next); };

  const openAdd = () => { setIsNew(true); setEditing({ id: "", type: "stdio" }); form.resetFields(); form.setFieldsValue({ type: "stdio" }); };
  const openEdit = (m: Mcp) => { setIsNew(false); setEditing(m); form.setFieldsValue({ ...m, args: (m.args || []).join(" "), envText: Object.entries(m.env || {}).map(([k, v]) => `${k}=${v}`).join("\n") }); };

  const submit = async () => {
    const v = await form.validateFields();
    const mcp: Mcp = { id: v.id, label: v.label, type: v.type, url: v.url, command: v.command, args: v.args ? String(v.args).split(/\s+/).filter(Boolean) : [], env: parseKv(v.envText), desc: v.desc };
    const mcps = isNew ? [...caps.mcps, mcp] : caps.mcps.map(x => x.id === (editing as Mcp).id ? mcp : x);
    await saveAll({ ...caps, mcps }); message.success("已保存能力"); setEditing(null);
  };
  const remove = async (id: string) => { await saveAll({ ...caps, mcps: caps.mcps.filter(x => x.id !== id) }); message.success("已删除"); };

  return (
    <Drawer open={open} onClose={onClose} width={720} title="🧩 能力库 · MCP" extra={<Button type="primary" onClick={openAdd}>＋ 新增 MCP</Button>}>
      <Typography.Paragraph type="secondary">统一管理 MCP，数字员工在「岗位档案」里按需启用，上岗时自动注入其 Codex 配置。</Typography.Paragraph>
      <Table rowKey="id" dataSource={caps.mcps} pagination={false} locale={{ emptyText: "还没有 MCP，点右上角新增" }} columns={[
        { title: "ID", dataIndex: "id", render: (v) => <code>{v}</code> },
        { title: "名称", dataIndex: "label" },
        { title: "类型", dataIndex: "type", render: (v) => <Tag>{v || "stdio"}</Tag> },
        { title: "命令 / URL", render: (_, r: Mcp) => <span style={{ fontSize: 12, color: "#5b6675" }}>{r.url || r.command}</span> },
        { title: "操作", render: (_, r: Mcp) => <Space><Button size="small" onClick={() => openEdit(r)}>编辑</Button><Popconfirm title="删除？" onConfirm={() => remove(r.id)}><Button size="small" danger>删除</Button></Popconfirm></Space> },
      ]} />
      <Typography.Title level={5} style={{ marginTop: 24 }}>🧩 Skill 技能（全局共享，只读）</Typography.Title>
      <Space wrap>{(caps.skills || []).map((s: any) => <Tag key={s.id}>{s.name || s.id}</Tag>)}{!(caps.skills || []).length && <Typography.Text type="secondary">暂无 Skill（由 ~/.codex/skills 扫描）</Typography.Text>}</Space>

      <Modal open={!!editing} title={isNew ? "新增 MCP" : "编辑 MCP"} onCancel={() => setEditing(null)} onOk={submit} okText="保存" destroyOnClose>
        <Form form={form} layout="vertical">
          <Form.Item name="id" label="ID（英文，唯一）" rules={[{ required: true }]}><Input placeholder="quant365" disabled={!isNew} /></Form.Item>
          <Form.Item name="label" label="名称"><Input placeholder="量化365行情" /></Form.Item>
          <Form.Item name="type" label="类型"><Select options={[{ value: "stdio", label: "stdio · 本地命令" }, { value: "http", label: "http · 远程URL" }]} /></Form.Item>
          <Form.Item noStyle shouldUpdate={(p, c) => p.type !== c.type}>{({ getFieldValue }) => getFieldValue("type") === "http"
            ? <Form.Item name="url" label="URL"><Input placeholder="https://..." /></Form.Item>
            : <><Form.Item name="command" label="命令"><Input placeholder="node" /></Form.Item><Form.Item name="args" label="参数 args（空格分隔）"><Input placeholder="server.js --port 8080" /></Form.Item></>}
          </Form.Item>
          <Form.Item name="envText" label="环境变量（每行 KEY=VALUE）"><Input.TextArea rows={3} placeholder={"API_KEY=xxx"} /></Form.Item>
          <Form.Item name="desc" label="说明"><Input placeholder="这个能力做什么" /></Form.Item>
        </Form>
      </Modal>
    </Drawer>
  );
}

function parseKv(text?: string): Record<string, string> {
  const out: Record<string, string> = {};
  String(text || "").split("\n").forEach(line => { const i = line.indexOf("="); if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim(); });
  return out;
}
