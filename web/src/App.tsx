import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Layout, Menu, Button, Badge, Space, Spin } from "antd";
import { PlusOutlined, AppstoreOutlined, ReadOutlined, RobotOutlined } from "@ant-design/icons";
import { api } from "./api";
import type { Meta, Bot } from "./types";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const EmployeeDetail = lazy(() => import("./pages/EmployeeDetail"));
const HireModal = lazy(() => import("./components/HireModal"));
const CapabilityDrawer = lazy(() => import("./components/CapabilityDrawer"));
const GuideModal = lazy(() => import("./components/GuideModal"));

const { Sider, Content } = Layout;
const Fallback = <div style={{ padding: 60, textAlign: "center" }}><Spin /></div>;

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [bots, setBots] = useState<Bot[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [showCap, setShowCap] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showHire, setShowHire] = useState(false);

  const loadBots = useCallback(async () => { const d = await api.bots(); setBots(d.bots); }, []);
  useEffect(() => { api.meta().then(setMeta); loadBots(); }, [loadBots]);
  // 定时 + 聚焦时同步在岗状态，避免侧栏快照过期与详情不一致
  useEffect(() => {
    let alive = true;
    const sync = async () => { try { const st = await api.status(); if (alive) setBots(prev => prev.map(b => st[b.name] ? { ...b, running: st[b.name].running, pid: st[b.name].pid } : b)); } catch {} };
    sync(); const t = setInterval(sync, 4000);
    const onFocus = () => sync(); window.addEventListener("focus", onFocus);
    return () => { alive = false; clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, []);

  return (
    <Layout style={{ height: "100vh" }}>
      <Sider width={280} theme="light" style={{ borderRight: "1px solid #eef1f6", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: 16, display: "flex", gap: 10, alignItems: "center" }}>
          <div className="brand-logo">同</div>
          <div><div style={{ fontWeight: 700 }}>Cowork</div><div style={{ fontSize: 12, color: "#94a0b1" }}>AI 数字员工中枢</div></div>
        </div>
        <div style={{ padding: "0 12px" }}>
          <Button type="primary" block icon={<PlusOutlined />} onClick={() => setShowHire(true)}>招聘数字员工</Button>
        </div>
        <div style={{ padding: "14px 16px 6px", fontSize: 12, color: "#94a0b1" }}>我的团队 · {bots.length}</div>
        <div style={{ flex: 1, overflowY: "auto" }}>
          <Menu mode="inline" selectedKeys={selected ? [selected] : []} onClick={({ key }) => setSelected(key)} style={{ border: "none" }}
            items={bots.map(b => ({ key: b.name, icon: <RobotOutlined />, label: <Space><span>{b.name}</span><Badge status={b.running ? "processing" : "default"} text={b.running ? "在岗" : "离岗"} /></Space> }))} />
        </div>
        <div style={{ padding: 12, borderTop: "1px solid #eef1f6", display: "flex", gap: 8 }}>
          <Button type="text" icon={<AppstoreOutlined />} onClick={() => setShowCap(true)}>能力库</Button>
          <Button type="text" icon={<ReadOutlined />} onClick={() => setShowGuide(true)}>指南</Button>
        </div>
      </Sider>
      <Content style={{ overflowY: "auto", background: "#f4f6fa" }}>
        <Suspense fallback={Fallback}>
          {selected
            ? <EmployeeDetail name={selected} meta={meta} onReload={loadBots} onDeleted={() => { setSelected(null); loadBots(); }} />
            : <Dashboard meta={meta} bots={bots} onOpen={setSelected} onHire={() => setShowHire(true)} />}
        </Suspense>
      </Content>
      <Suspense fallback={null}>
        <HireModal open={showHire} onClose={() => setShowHire(false)} meta={meta} onCreated={(n) => { loadBots(); setShowHire(false); setSelected(n); }} />
        {showCap && <CapabilityDrawer open onClose={() => setShowCap(false)} />}
        {showGuide && <GuideModal open onClose={() => setShowGuide(false)} />}
      </Suspense>
    </Layout>
  );
}
