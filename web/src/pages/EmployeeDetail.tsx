import { useCallback, useEffect, useState } from "react";
import { Card, Tabs, Form, Input, Select, Button, Space, Tag, App as AntApp, Modal, Table, Switch, Popconfirm, Typography, Alert } from "antd";
import { api } from "../api";
import type { BotDetail, Meta, Schedule, Capabilities } from "../types";
import WorklogChat from "../components/WorklogChat";

export default function EmployeeDetail({ name, meta, onReload, onDeleted }: { name: string; meta: Meta | null; onReload: () => void; onDeleted: () => void }) {
  const { message } = AntApp.useApp();
  const [detail, setDetail] = useState<BotDetail | null>(null);
  const [caps, setCaps] = useState<Capabilities>({ mcps: [], skills: [] });
  const [busy, setBusy] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    const d = await api.detail(name); setDetail(d);
    form.setFieldsValue({
      role: d.cfg.role, department: d.cfg.department, model: d.cfg.model, sandbox: d.cfg.sandbox || "workspace-write",
      reasoningEffort: d.cfg.reasoningEffort || "low", appId: d.cfg.appId, appSecret: d.cfg.appSecret, soul: d.cfg.soul,
      allowedUsers: (d.cfg.allowedUsers || []).join(", "), enabledMcps: d.cfg.enabledMcps || [], enabledSkills: d.cfg.enabledSkills || [],
    });
  }, [name, form]);

  useEffect(() => { load(); api.capabilities().then(setCaps); }, [load]);
  if (!detail) return <div style={{ padding: 24 }}><Card loading /></div>;

  const c = detail.cfg, st = detail.status;
  const platLabel = meta?.platforms.find(p => p.id === (c.platform || "feishu"))?.label || c.platform || "feishu";
  const configured = !!c.appId && String(c.appId).startsWith("cli_") && !String(c.appId).includes("填");

  const save = async () => {
    const v = await form.validateFields();
    const allowedUsers = String(v.allowedUsers || "").split(",").map((s: string) => s.trim()).filter(Boolean);
    await api.patch(name, { role: v.role, department: v.department, model: v.model, sandbox: v.sandbox, reasoningEffort: v.reasoningEffort, appId: v.appId, appSecret: v.appSecret, soul: v.soul, allowedUsers, enabledMcps: v.enabledMcps, enabledSkills: v.enabledSkills });
    message.success("档案已保存"); load(); onReload();
  };
  const toggle = async () => {
    setBusy(true);
    try { if (st.running) { await api.stop(name); message.success("已离岗"); } else { await api.start(name); message.success("已在岗"); } }
    catch (e: any) { message.error(e.message); } finally { setBusy(false); setTimeout(() => { load(); onReload(); }, 700); }
  };
  const genSoul = async () => {
    setBusy(true); message.loading({ content: "AI 生成中…", key: "gs", duration: 0 });
    try { const d = await api.genSoul(name); form.setFieldsValue({ soul: d.soul }); message.success({ content: "已生成，记得保存", key: "gs" }); }
    catch (e: any) { message.error({ content: e.message, key: "gs" }); } finally { setBusy(false); }
  };
  const doRename = () => {
    let val = name;
    Modal.confirm({ title: "改名", content: <Input defaultValue={name} onChange={e => (val = e.target.value)} />, onOk: async () => { await api.rename(name, val); onDeleted(); } });
  };
  const del = async () => { try { await api.del(name); message.success("已解雇"); onDeleted(); } catch (e) { message.error("解雇失败：" + ((e as any)?.message || String(e))); } };
  const reset = async () => { await api.reset(name); message.success("上下文已重置，记忆与技能保留"); load(); };

  return (
    <div style={{ padding: 24, maxWidth: 1080, margin: "0 auto" }}>
      <Card>
        <Space align="start" style={{ justifyContent: "space-between", width: "100%" }} wrap>
          <Space align="start">
            <div className="brand-logo" style={{ width: 46, height: 46, fontSize: 20 }}>{name.slice(0, 1)}</div>
            <div>
              <Typography.Title level={4} style={{ margin: 0 }}>{name}</Typography.Title>
              <Space size={4} wrap style={{ marginTop: 6 }}>
                <span className={"status-pill " + (st.running ? "on" : "off")}><i />{st.running ? "在岗" : "离岗"}</span>
                <Tag color="purple">{c.department || "未分组"}</Tag>
                <Tag color="blue">{platLabel}</Tag>
                <Tag color={configured ? "cyan" : "orange"}>{configured ? "工牌就绪" : "待配工牌"}</Tag>
              </Space>
            </div>
          </Space>
          <Space wrap>
            <Button type={st.running ? "default" : "primary"} danger={st.running} loading={busy} onClick={toggle}>{st.running ? "离岗" : "回岗"}</Button>
            <Button onClick={reset}>重置上下文</Button>
            <Button onClick={doRename}>改名</Button>
            <Popconfirm title="确认解雇？不可撤销" onConfirm={del}><Button danger>解雇</Button></Popconfirm>
          </Space>
        </Space>
      </Card>

      <Card style={{ marginTop: 16 }}>
        <Tabs items={[
          { key: "profile", label: "岗位档案", children: <ProfileForm form={form} caps={caps} onSave={save} onGenSoul={genSoul} busy={busy} /> },
          { key: "worklog", label: "工作记录", children: <WorklogChat name={name} /> },
          { key: "skills", label: "技能", children: <SkillsPanel name={name} /> },
          { key: "sched", label: "工作计划", children: <SchedulePanel name={name} schedules={c.schedules || []} onSaved={load} /> },
          { key: "runtime", label: "运行状态", children: <RunLog name={name} running={st.running} /> },
        ]} />
      </Card>
    </div>
  );
}

function ProfileForm({ form, caps, onSave, onGenSoul, busy }: any) {
  return (
    <Form form={form} layout="vertical" style={{ maxWidth: 780 }}>
      <Form.Item name="role" label="岗位 / 职责"><Input placeholder="如 数据日报 / 客服答疑" /></Form.Item>
      <Form.Item name="department" label="部门"><Input placeholder="如 运营 / 研发" /></Form.Item>
      <Form.Item name="model" label="模型（智力，留空＝默认）"><Input placeholder="留空＝跟随默认" /></Form.Item>
      <Form.Item name="appId" label="App ID / 工牌标识"><Input placeholder="飞书为 cli_xxx" /></Form.Item>
      <Form.Item name="appSecret" label="App Secret / 密钥"><Input.Password placeholder="••••••••" /></Form.Item>
      <Form.Item name="sandbox" label="权限档位">
        <Select options={[{ value: "workspace-write", label: "workspace-write · 限定工位（推荐）" }, { value: "read-only", label: "read-only · 只读" }, { value: "danger-full-access", label: "danger-full-access · 完全访问（谨慎）" }]} />
      </Form.Item>
      <Form.Item name="reasoningEffort" label="思考强度">
        <Select options={[{ value: "low", label: "low · 快速不发散（默认）" }, { value: "medium", label: "medium · 均衡" }, { value: "high", label: "high · 深度思考" }]} />
      </Form.Item>
      <Form.Item name="allowedUsers" label="授权用户 ID（逗号分隔；留空＝拒绝所有人；* ＝全员）"><Input placeholder="用户ID_1, 用户ID_2" /></Form.Item>
      <Form.Item name="enabledMcps" label="启用能力（MCP）"><Select mode="multiple" placeholder="从能力库选择" options={caps.mcps.map((m: any) => ({ value: m.id, label: m.label || m.id }))} /></Form.Item>
      <Form.Item name="enabledSkills" label="建议技能（Skill）"><Select mode="multiple" placeholder="选择技能" options={(caps.skills || []).map((s: any) => ({ value: s.id, label: s.name || s.id }))} /></Form.Item>
      <Form.Item name="soul" label={<Space>灵魂设定 Soul <Button size="small" type="link" onClick={onGenSoul} disabled={busy}>✨ AI 生成草案</Button></Space>}>
        <Input.TextArea rows={4} placeholder="性格·语气·原则·边界" />
      </Form.Item>
      <Button type="primary" onClick={onSave}>保存档案</Button>
    </Form>
  );
}

// 技能页：展示该员工可发现的技能（本员工自学/手动 + 全局），可点开看完整内容
function SkillsPanel({ name }: { name: string }) {
  const { message } = AntApp.useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [view, setView] = useState<any | null>(null);
  const load = async () => { try { const d = await api.employeeSkills(name); setRows(d.skills || []); } catch (e) { message.error("读取技能失败：" + ((e as any)?.message || e)); } };
  useEffect(() => { load(); }, [name]);
  const del = async (r: any) => {
    try {
      if (r.scope === "全局") await api.deleteGlobalSkill(r.id); else await api.deleteEmployeeSkill(name, r.id);
      message.success("已删除技能：" + (r.name || r.id)); load();
    } catch (e) { message.error("删除失败：" + ((e as any)?.message || e)); }
  };
  if (!rows.length) return <Alert type="info" showIcon message="该员工暂无技能" description="数字员工在对话中自主学习沉淀的技能会出现在这里；也可在「能力库」全局新增。" />;
  return (
    <>
      <Alert type="warning" showIcon style={{ marginBottom: 10 }} message="删除不可撤销" description="「本员工」技能删除仅影响该员工；「全局」技能被所有数字员工共享，删除会影响整个团队，请谨慎。" />
      <Table rowKey="dir" dataSource={rows} pagination={false} locale={{ emptyText: "暂无" }} columns={[
        { title: "技能", dataIndex: "name", render: (v, r: any) => <a onClick={() => setView(r)}>{v}</a> },
        { title: "来源", dataIndex: "scope", width: 110, render: (v) => <Tag color={v === "本员工" ? "green" : "blue"}>{v}</Tag> },
        { title: "说明", dataIndex: "description", ellipsis: true },
        { title: "操作", width: 160, render: (_, r: any) => <Space>
          <Button size="small" onClick={() => setView(r)}>查看内容</Button>
          <Popconfirm
            title={"删除技能「" + (r.name || r.id) + "」？"}
            description={r.scope === "全局" ? "该技能为全局共享，删除后所有员工都不可用，确认？" : "删除后该员工不再拥有此技能，不可恢复。"}
            okText="确认删除" okButtonProps={{ danger: true }} cancelText="取消"
            onConfirm={() => del(r)}>
            <Button size="small" danger>删除</Button>
          </Popconfirm>
        </Space> },
      ]} />
      <Modal open={!!view} title={"技能内容 · " + (view?.name || "")} footer={<Button onClick={() => setView(null)}>关闭</Button>} width={720} onCancel={() => setView(null)}>
        <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 13, lineHeight: 1.6, background: "#f6f8fb", padding: 14, borderRadius: 8, maxHeight: "60vh", overflow: "auto" }}>{view?.content || "（无内容）"}</pre>
      </Modal>
    </>
  );
}

function SchedulePanel({ name, schedules, onSaved }: { name: string; schedules: Schedule[]; onSaved: () => void }) {
  const { message } = AntApp.useApp();
  const [rows, setRows] = useState<Schedule[]>(schedules);
  useEffect(() => setRows(schedules), [schedules]);
  const persist = async (next: Schedule[]) => { setRows(next); await api.patch(name, { schedules: next }); message.success("已保存工作计划"); onSaved(); };
  if (!rows.length) return <Alert type="info" showIcon message="还没有工作计划" description="在群里对员工说「每天9点提醒我…」即可自动创建，这里可查看、停用或删除。" />;
  return (
    <Table rowKey={(r) => r.id} dataSource={rows} pagination={false} columns={[
      { title: "名称", dataIndex: "name" },
      { title: "Cron", dataIndex: "cron", render: (v) => <code>{v}</code> },
      { title: "指令", dataIndex: "prompt", ellipsis: true },
      { title: "来源", dataIndex: "source", render: (v) => <Tag>{v === "chat" ? "对话创建" : "手动"}</Tag> },
      { title: "启用", render: (_, r) => <Switch checked={r.enabled !== false} onChange={(ck) => persist(rows.map(x => x.id === r.id ? { ...x, enabled: ck } : x))} /> },
      { title: "操作", render: (_, r) => <Popconfirm title="删除该计划？" onConfirm={() => persist(rows.filter(x => x.id !== r.id))}><Button danger size="small">删除</Button></Popconfirm> },
    ]} />
  );
}

function RunLog({ name, running }: { name: string; running: boolean }) {
  const [log, setLog] = useState("");
  useEffect(() => {
    let alive = true;
    const tick = async () => { const d = await api.log(name); if (alive) setLog(d.log || ""); };
    tick(); const t = setInterval(tick, 2000); return () => { alive = false; clearInterval(t); };
  }, [name]);
  return (
    <div>
      <Space style={{ marginBottom: 10 }}><Tag color={running ? "green" : "default"}>{running ? "进程运行中" : "未运行"}</Tag><Typography.Text type="secondary">桥接进程实时输出</Typography.Text></Space>
      <pre style={{ background: "#0f1420", color: "#c8d2e0", padding: 16, borderRadius: 12, height: 420, overflow: "auto", fontFamily: "Cascadia Code, Consolas, monospace", fontSize: 12.5, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{log || "(暂无运行输出)"}</pre>
    </div>
  );
}
