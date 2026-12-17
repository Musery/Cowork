import { Modal, Steps } from "antd";
export default function GuideModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onCancel={onClose} onOk={onClose} okText="知道了" cancelText={null} width={640} title="📖 数字员工入职指南">
      <p style={{ color: "#5b6675" }}>一名数字员工需要「平台工牌 + Codex 大脑」。以<b>飞书</b>为例（钉钉 / 企业微信流程类似）。</p>
      <Steps direction="vertical" size="small" current={99} status="process" items={[
        { title: "建工牌", description: "飞书开放平台 → 企业自建应用，一位员工对应一个独立应用。" },
        { title: "取凭证", description: "「凭证与基础信息」复制 App ID / App Secret。" },
        { title: "赋能力", description: "「应用能力」→ 添加「机器人」。" },
        { title: "开权限", description: "至少 im:message（收+发）、im:chat（读群）；如需 🤔/✅ 表情状态，再开「添加表情回复」。" },
        { title: "接事件", description: "订阅方式选「使用长连接接收事件」，添加 im.message.receive_v1。" },
        { title: "发版本", description: "创建版本并提交；改权限后须重新发版。" },
        { title: "授权上岗", description: "启动后 @ 它，回显用户 ID，填进「授权用户」即正式上岗。" },
      ]} />
    </Modal>
  );
}
