import { useState } from "react";
import { Modal, Form, Input, Select, App as AntApp } from "antd";
import { api } from "../api";
import type { Meta } from "../types";

export default function HireModal({ open, onClose, meta, onCreated }: { open: boolean; onClose: () => void; meta: Meta | null; onCreated: (n: string) => void }) {
  const { message } = AntApp.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const ok = async () => {
    const v = await form.validateFields(); setBusy(true);
    try { const d = await api.create(v); message.success("已办理入职"); form.resetFields(); onCreated(d.name); }
    catch (e: any) { message.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} title="招聘数字员工" onCancel={onClose} onOk={ok} confirmLoading={busy} okText="办理入职" destroyOnClose>
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="员工姓名" rules={[{ required: true, message: "姓名必填" }]}><Input placeholder="如 小报 / 数据员" /></Form.Item>
        <Form.Item name="role" label="岗位 / 职责"><Input placeholder="每天汇总多维表格发到部门群" /></Form.Item>
        <Form.Item name="department" label="部门"><Input placeholder="如 运营" /></Form.Item>
        <Form.Item name="platform" label="办公平台" initialValue="feishu"><Select options={(meta?.platforms || []).filter(p => p.ready).map(p => ({ value: p.id, label: p.label }))} /></Form.Item>
        <Form.Item name="appId" label="App ID"><Input placeholder="飞书为 cli_xxx" /></Form.Item>
        <Form.Item name="appSecret" label="App Secret"><Input.Password placeholder="留空可稍后填" /></Form.Item>
      </Form>
    </Modal>
  );
}
