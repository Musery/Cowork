// 渠道注册表 + 工厂：新增平台只需在此登记，编排层/管理台自动识别。
const FeishuChannel = require("./feishu");

// 已实现的渠道（可被 create 实例化）
const registry = {
  feishu: FeishuChannel,
  // 未来接入示例（实现 base.js 契约后在此登记即可）：
  // dingtalk: require("./dingtalk"),
  // wecom:    require("./wecom"),
};

// 平台路线图：供管理台展示"支持 / 即将支持"。未实现的也列出来，体现扩展能力。
const roadmap = [
  { id: "feishu",   label: "飞书",       status: "ready" },
  { id: "dingtalk", label: "钉钉",       status: "planned" },
  { id: "wecom",    label: "企业微信",   status: "planned" },
];

function create(platform, cfg) {
  const Cls = registry[platform];
  if (!Cls) throw new Error("暂不支持的平台: " + platform + "（已支持: " + Object.keys(registry).join(", ") + "）");
  return new Cls(cfg);
}
function isSupported(platform) { return !!registry[platform]; }
function platforms() {
  return roadmap.map(p => ({ ...p, ready: !!registry[p.id] }));
}
module.exports = { registry, create, isSupported, platforms, FeishuChannel };
