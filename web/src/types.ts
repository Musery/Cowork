export interface Platform { id: string; label: string; status: string; ready: boolean; }
export interface Meta { name: string; en: string; title: string; tagline: string; engine: string; platforms: Platform[]; }
export interface Bot {
  name: string; role: string; department: string; platform: string; platformLabel: string;
  appId?: string; model: string; sandbox: string; allowedCount: number; configured: boolean;
  running: boolean; pid: number | null; uptime: number; workload: number; lastActive: string | null;
  enabledMcps: string[]; reasoningEffort: string;
}
export interface Dashboard { total: number; onDuty: number; records: number; today: number; activeChats: number; }
export interface Turn { role: "user" | "assistant" | "reasoning" | "tool"; text?: string; tool?: string; args?: any; }
export interface WorklogSession { sessionId: string; chatId: string; lastTs: string; turns: Turn[]; }
export interface BotDetail { name: string; cfg: any; history: any[]; status: { running: boolean; pid: number | null }; }
export interface Mcp {
  id: string; label?: string; type?: string; url?: string; command?: string;
  args?: string[]; env?: Record<string, string>; headers?: Record<string, string>; desc?: string;
  auth?: string; authMode?: string; bearerTokenEnvVar?: string; envHeaders?: Record<string, string>; authUrl?: string;
}
export interface Capabilities { mcps: Mcp[]; skills: any[]; }
export interface Schedule { id: string; name: string; cron: string; prompt: string; chatId: string; enabled: boolean; source: string; }
