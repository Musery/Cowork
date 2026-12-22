async function j(r: Response) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as any).error || r.statusText);
  return d;
}
const get = (u: string) => fetch(u).then(j);
const send = (u: string, method: string, body?: any) =>
  fetch(u, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(j);

export const api = {
  meta: () => get("/api/meta"),
  bots: () => get("/api/bots"),
  dashboard: () => get("/api/dashboard"),
  status: () => get("/api/status"),
  detail: (n: string) => get("/api/bots/" + encodeURIComponent(n)),
  create: (b: any) => send("/api/bots", "POST", b),
  patch: (n: string, b: any) => send("/api/bots/" + encodeURIComponent(n), "PATCH", b),
  del: (n: string) => send("/api/bots/" + encodeURIComponent(n), "DELETE"),
  start: (n: string) => send("/api/bots/" + encodeURIComponent(n) + "/start", "POST"),
  stop: (n: string) => send("/api/bots/" + encodeURIComponent(n) + "/stop", "POST"),
  log: (n: string) => get("/api/bots/" + encodeURIComponent(n) + "/log"),
  worklog: (n: string) => get("/api/bots/" + encodeURIComponent(n) + "/worklog"),
  genSoul: (n: string) => send("/api/bots/" + encodeURIComponent(n) + "/gen-soul", "POST"),
  rename: (n: string, name: string) => send("/api/bots/" + encodeURIComponent(n) + "/rename", "POST", { name }),
  reset: (n: string) => send("/api/bots/" + encodeURIComponent(n) + "/reset", "POST"),
  employeeSkills: (n: string) => get("/api/bots/" + encodeURIComponent(n) + "/skills"),
  deleteGlobalSkill: (id: string) => send("/api/skills?id=" + encodeURIComponent(id), "DELETE"),
  deleteEmployeeSkill: (n: string, id: string) => send("/api/bots/" + encodeURIComponent(n) + "/skills/" + encodeURIComponent(id), "DELETE"),
  capabilities: () => get("/api/capabilities"),
  saveCapabilities: (c: any) => send("/api/capabilities", "PUT", c),
  oauthLogin: (id: string) => send("/api/capabilities/" + encodeURIComponent(id) + "/oauth", "POST"),
  oauthStatus: (id: string) => get("/api/capabilities/" + encodeURIComponent(id) + "/oauth-status"),
  mcpTools: (id: string) => get("/api/capabilities/" + encodeURIComponent(id) + "/tools"),
};
