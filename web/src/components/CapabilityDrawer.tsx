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
  const openEdit = (m: Mcp) => {
    setIsNew(false); setEditing(m);
    form.setFieldsValue({
      ...m,
      args: (m.args || []).join(" "),
      envText: kvToText(m.env),
      headersText: kvToText(m.headers),
      envHeadersText: kvToText(m.envHeaders),
    });
  };

  const submit = async () => {
    const v = await form.validateFields();
    const mcp: Mcp = {
      id: v.id, label: v.label, type: v.type, url: v.url, command: v.command,
      args: v.args ? String(v.args).split(/\s+/).filter(Boolean) : [], env: parseKv(v.envText), desc: v.desc,
      // 仅远程 URL 型携带鉴权相关字段
      auth: v.type === "http" ? (v.auth || undefined) : undefined,
      authUrl: v.type === "http" ? (v.authUrl || undefined) : undefined,
      bearerTokenEnvVar: v.type === "http" ? (v.bearerTokenEnvVar || undefined) : undefined,
      headers: v.type === "http" ? parseKv(v.headersText) : undefined,
      envHeaders: v.type === "http" ? parseKv(v.envHeadersText) : undefined,
    };
    const mcps = isNew ? [...caps.mcps, mcp] : caps.mcps.map(x => x.id === (editing as Mcp).id ? mcp : x);
    await saveAll({ ...caps, mcps }); message.success("已保存能力"); setEditing(null);
  };
  const remove = async (id: string) => { await saveAll({ ...caps, mcps: caps.mcps.filter(x => x.id !== id) }); message.success("已删除"); };

  const applyPaste = () => {
    const el = document.getElementById("cap-paste-token") as HTMLTextAreaElement | null;
    const raw = (el?.value || "").trim();
    if (!raw) { message.warning("请先粘贴令牌"); return; }
    const val = extractAuth(raw);
    if (!val) { message.error("未能识别有效令牌"); return; }
    const cur = form.getFieldValue("headersText") || "";
    const map = parseKv(cur); map.Authorization = val;
    const merged = Object.entries(map).map(([k, v]) => `${k}=${v}`).join("\n");
    form.setFieldsValue({ headersText: merged });
    if (el) el.value = "";
    message.success("已填充 Authorization，请确认后保存");
  };

  const doOauth = async (id: string) => { try { const r = await api.oauthLogin(id); message.success(r.msg || "已发起授权，请在浏览器完成"); } catch (e: any) { message.error(e.message || "授权失败"); } };
  const doOauthLogout = async (id: string) => { try { const r = await api.oauthLogout(id); message.success(r.msg || "已登出"); } catch (e: any) { message.error(e.message || "登出失败"); } };

  return (
    <Drawer open={open} onClose={onClose} width={760} title="🧩 能力库 · MCP" extra={<Button type="primary" onClick={openAdd}>＋ 新增 MCP</Button>}>
      <Typography.Paragraph type="secondary">统一管理 MCP，数字员工在「岗位档案」里按需启用，上岗时自动注入其 Codex 配置。</Typography.Paragraph>
      <Table rowKey="id" dataSource={caps.mcps} pagination={false} locale={{ emptyText: "还没有 MCP，点右上角新增" }} columns={[
        { title: "ID", dataIndex: "id", render: (v) => <code>{v}</code> },
        { title: "名称", dataIndex: "label" },
        { title: "类型", dataIndex: "type", render: (v, r: Mcp) => <Space size={4}><Tag>{v || "stdio"}</Tag>{r.url && r.auth === "oauth" && <Tag color="blue">OAuth</Tag>}</Space> },
        { title: "命令 / URL", render: (_, r: Mcp) => <span style={{ fontSize: 12, color: "#5b6675" }}>{r.url || r.command}</span> },
        { title: "操作", render: (_, r: Mcp) => <Space wrap>
          <Button size="small" onClick={() => openEdit(r)}>编辑</Button>
          {r.url && <Button size="small" onClick={() => doOauth(r.id)}>OAuth 授权</Button>}
          {r.url && <Popconfirm title="清除该 MCP 的授权令牌？" onConfirm={() => doOauthLogout(r.id)}><Button size="small">登出</Button></Popconfirm>}
          <Popconfirm title="删除？" onConfirm={() => remove(r.id)}><Button size="small" danger>删除</Button></Popconfirm>
        </Space> },
      ]} />
      <Typography.Title level={5} style={{ marginTop: 24 }}>🧩 Skill 技能（全局共享，只读）</Typography.Title>
      <Space wrap>{(caps.skills || []).map((s: any) => <Tag key={s.id}>{s.name || s.id}</Tag>)}{!(caps.skills || []).length && <Typography.Text type="secondary">暂无 Skill（由 ~/.codex/skills 扫描）</Typography.Text>}</Space>

      <Modal open={!!editing} title={isNew ? "新增 MCP" : "编辑 MCP"} onCancel={() => setEditing(null)} onOk={submit} okText="保存" width={560} destroyOnClose>
        <Form form={form} layout="vertical">
          <Form.Item name="id" label="ID（英文，唯一）" rules={[{ required: true }]}><Input placeholder="quant365" disabled={!isNew} /></Form.Item>
          <Form.Item name="label" label="名称"><Input placeholder="量化365行情" /></Form.Item>
          <Form.Item name="type" label="类型"><Select options={[{ value: "stdio", label: "stdio · 本地命令" }, { value: "http", label: "http · 远程URL" }]} /></Form.Item>
          <Form.Item noStyle shouldUpdate={(p, c) => p.type !== c.type}>{({ getFieldValue }) => getFieldValue("type") === "http"
            ? <>
              <Form.Item name="url" label="URL"><Input placeholder="https://..." /></Form.Item>
              <Form.Item name="authUrl" label="认证页地址（可选）" tooltip="若该服务需要登录获取令牌，填它的登录/授权页 URL，下面可一键在浏览器打开，登录后把令牌粘贴到右侧自动填充 Authorization。">
                <Input placeholder="https://.../login 或 /token（留空则用 URL 本身）" />
              </Form.Item>
              <Form.Item noStyle shouldUpdate={(p, c) => p.url !== c.url || p.authUrl !== c.authUrl}>{({ getFieldValue }) => (
                <Button size="small" style={{ marginBottom: 16 }} onClick={() => { const t = getFieldValue("authUrl") || getFieldValue("url"); if (t) window.open(t, "_blank", "noopener"); else message.warning("请先填写认证页地址或 URL"); }}>↗ 打开认证地址登录</Button>
              )}</Form.Item>
              <Form.Item name="auth" label="鉴权方式" tooltip="OAuth 2.1：保存后点列表里「OAuth 授权」在浏览器登录；令牌存钥匙串自动刷新。bearer：用环境变量名提供令牌。">
                <Select allowClear placeholder="默认 OAuth（留空即可）" options={[{ value: "oauth", label: "oauth · OAuth 2.1（默认）" }, { value: "chatgpt", label: "chatgpt · ChatGPT 账号鉴权" }]} />
              </Form.Item>
              <Form.Item name="bearerTokenEnvVar" label="Bearer 令牌环境变量名" tooltip="填一个环境变量名（如 MCP_TOKEN），其值作为 Bearer 令牌。Codex 不接受内联令牌。">
                <Input placeholder="留空表示不用 bearer；例如 MCP_TOKEN" />
              </Form.Item>
              <Form.Item label="从登录结果自动填充 Authorization" tooltip="登录后从对方页面/接口复制的 token，粘进来会自动识别（支持裸 token / Bearer xxx / Authorization: Bearer xxx）并写入下方固定请求头。仅本地填充，确认无误再保存。">
                <Space.Compact style={{ width: "100%" }}>
                  <Input.TextArea rows={2} id="cap-paste-token" placeholder="粘贴令牌，例如：sk-xxxx 或 Bearer sk-xxxx 或 整行 Authorization: Bearer sk-xxxx" style={{ flex: 1 }} />
                  <Button style={{ height: "auto" }} onClick={applyPaste}>自动填充</Button>
                </Space.Compact>
              </Form.Item>
              <Form.Item name="headersText" label="固定请求头（每行 KEY=VALUE）" tooltip="例如 Authorization=Bearer xxx。令牌不建议直接写死，优先用 OAuth 或环境变量。"><Input.TextArea rows={2} placeholder={"Authorization=Bearer <token>"} /></Form.Item>
              <Form.Item name="envHeadersText" label="请求头取自环境变量（每行 KEY=ENVVAR）" tooltip="把头部的值从环境变量读取，避免明文落盘。"><Input.TextArea rows={2} placeholder={"Authorization=MY_MCP_AUTH_HEADER"} /></Form.Item>
            </>
            : <><Form.Item name="command" label="命令"><Input placeholder="node" /></Form.Item><Form.Item name="args" label="参数 args（空格分隔）"><Input placeholder="server.js --port 8080" /></Form.Item></>}
          </Form.Item>
          <Form.Item name="envText" label={form.getFieldValue("type") === "http" ? "环境变量（每行 KEY=VALUE，可选）" : "环境变量（每行 KEY=VALUE）"}><Input.TextArea rows={2} placeholder={"API_KEY=xxx"} /></Form.Item>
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
function kvToText(obj?: Record<string, string>): string {
  return Object.entries(obj || {}).map(([k, v]) => `${k}=${v}`).join("\n");
}

// 从用户粘贴内容里提取 Authorization 头值：兼容 裸token / "Bearer xxx" / "Authorization: Bearer xxx" / JSON 里的 token 字段
function extractAuth(raw: string): string {
  let t = raw.trim();
  const line = t.split("\n").map(x => x.trim()).find(x => /^authorization\b/i.test(x) || /^bearer\b/i.test(x)) || t;
  let m = line.match(/^authorization\s*[:=]\s*(.+)$/i); if (m) t = m[1].trim();
  m = t.match(/^bearer\s+(.+)$/i); if (m) return "Bearer " + m[1].trim();
  m = t.match(/"(?:access_token|token|api_?key|key|authorization)"\s*:\s*"([^"]+)"/i); if (m) { const v = m[1].trim(); return /^bearer\s/i.test(v) ? v : "Bearer " + v; }
  if (/^[A-Za-z0-9._:\/+\-]+$/.test(t)) return "Bearer " + t;
  return t.startsWith("Basic ") || /^[A-Za-z-]+\s+\S+$/.test(t) ? t : "Bearer " + t;
}
