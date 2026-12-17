import { useEffect, useState } from "react";
import { Row, Col, Card, Statistic, Empty, Button, Tag, Space, Typography } from "antd";
import { TeamOutlined, ClockCircleOutlined, MessageOutlined, CheckCircleOutlined, PlusOutlined } from "@ant-design/icons";
import { api } from "../api";
import type { Bot, Dashboard as Dash, Meta } from "../types";

export default function Dashboard({ meta, bots, onOpen, onHire }: { meta: Meta | null; bots: Bot[]; onOpen: (n: string) => void; onHire: () => void }) {
  const [dash, setDash] = useState<Dash | null>(null);
  useEffect(() => {
    let alive = true;
    const f = () => api.dashboard().then(d => alive && setDash(d)).catch(() => {});
    f(); const t = setInterval(f, 8000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (!bots.length) return (
    <div style={{ padding: 80 }}>
      <Empty description={<span>还没有数字员工，雇佣一位开始吧</span>}>
        <Button type="primary" icon={<PlusOutlined />} onClick={onHire}>招聘第一位数字员工</Button>
      </Empty>
    </div>
  );

  return (
    <div style={{ padding: 24, maxWidth: 1200, margin: "0 auto" }}>
      <Typography.Title level={3}>我的数字员工团队</Typography.Title>
      <Typography.Paragraph type="secondary">每位员工 = Codex 大脑 + 大模型智力 + IM 办公平台 + 机器人身份</Typography.Paragraph>
      <Row gutter={16} style={{ marginBottom: 20 }}>
        <Col xs={12} md={6}><Card><Statistic title="员工总数" value={dash?.total ?? bots.length} prefix={<TeamOutlined />} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="在岗" value={dash?.onDuty ?? 0} prefix={<CheckCircleOutlined />} valueStyle={{ color: "#16a34a" }} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="今日处理" value={dash?.today ?? 0} prefix={<ClockCircleOutlined />} /></Card></Col>
        <Col xs={12} md={6}><Card><Statistic title="累计记录" value={dash?.records ?? 0} prefix={<MessageOutlined />} /></Card></Col>
      </Row>
      <Row gutter={[16, 16]}>
        {bots.map(b => (
          <Col xs={24} sm={12} lg={8} key={b.name}>
            <Card hoverable onClick={() => onOpen(b.name)}
              title={<Space><div className="brand-logo" style={{ width: 32, height: 32, fontSize: 15 }}>{b.name.slice(0, 1)}</div><div><div style={{ fontWeight: 700 }}>{b.name}</div><div style={{ fontSize: 12, color: "#94a0b1", fontWeight: 400 }}>{b.role || b.platformLabel}</div></div></Space>}
              extra={<span className={"status-pill " + (b.running ? "on" : "off")}><i />{b.running ? "在岗" : "离岗"}</span>}>
              <Space direction="vertical" size={4} style={{ width: "100%" }}>
                <Typography.Text type="secondary">部门：{b.department || "未分组"}</Typography.Text>
                <Typography.Text type="secondary">工作记录：{b.workload} 条</Typography.Text>
                <Typography.Text type="secondary">最近活动：{b.lastActive ? new Date(b.lastActive).toLocaleString() : "—"}</Typography.Text>
              </Space>
            </Card>
          </Col>
        ))}
      </Row>
    </div>
  );
}
