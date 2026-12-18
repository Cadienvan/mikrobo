// The wire contract between the UI server and the page, declared here on purpose:
// this folder is also compiled for the browser and must not import server modules.

export type ActivityKind =
  | "user"
  | "answer"
  | "assistant"
  | "tool"
  | "tool_result"
  | "message"
  | "spawn"
  | "status"
  | "approval"
  | "command"
  | "config"
  | "thinking"
  | "reasoning"
  | "usage"
  | "todo";

export type ActivityEvent = {
  ts: string;
  agent: string;
  kind: ActivityKind;
  text: string;
  to?: string;
  tokens?: { input: number; output: number };
  source?: "web";
  data?: Record<string, unknown>;
};

export type TabInfo = {
  id: string;
  session: string;
  title: string;
  busy: boolean;
  pending: number;
  approvals: number;
  questions: number;
  error: string | null;
  model: string;
  effort: string | null;
  tier: string | null;
  auto: "off" | "read" | "yolo";
};

export type PendingApproval = { id: number; agent: string; title: string; detail?: string; allowAlways: boolean };
export type OpenQuestion = { id: number; agent: string; text: string; recommended: string; reason?: string; options: string[] };
export type ContextUsage = { used: number; total: number; estimated: boolean };

export type StateMessage = {
  type: "state";
  workspace: string;
  home: string;
  tabs: TabInfo[];
  network: boolean;
  setupNeeded: boolean;
  context: ContextUsage;
  pending: PendingApproval[];
  questions: OpenQuestion[];
  queued: string[];
};

export type ResetMessage = {
  type: "reset";
  tab: string;
  session: string;
  events: ActivityEvent[];
  busy: boolean;
  activeAgents: string[];
  partials?: Record<string, string>;
};

export type StreamMessage =
  | ResetMessage
  | StateMessage
  | { type: "event"; event: ActivityEvent }
  | { type: "delta"; agent: string; text: string; reasoning?: true };

export type TodoItem = { text: string; status: "pending" | "doing" | "done" };

export type InputReply = { ok?: boolean; notice?: string; failed?: boolean; error?: string };

export type SessionSummary = { id: string; startedAt: string; turns: number; preview: string; updatedAt: number; openIn: string | null };
export type SessionsReply = { current: string; sessions: SessionSummary[] };

export type ModelInfo = { name: string; provider?: string; issue?: string };
export type ModelChoice = { model: string | null; effort: string | null };
export type ConfigReply = {
  main: { model: string; effort: string | null; tier: string | null };
  tiers: Record<"high" | "medium" | "low", ModelChoice>; // as saved
  effective: Record<"high" | "medium" | "low", ModelChoice>; // what each tier gives: a tier that is not set uses medium
  models: ModelInfo[];
  issues: Record<string, string>; // what is wrong with each model in use (the tab's, the tiers'), by name
  warning?: string;
  error?: string;
};

export type ScheduleOutcome = "ok" | "error" | "stopped" | "limit" | "running";
export type Schedule = {
  id: string;
  cadence: string;
  prompt: string;
  status: "active" | "paused" | "done";
  running?: boolean;
  autoDestroy?: boolean;
  reuseTab?: boolean;
  nextRunAt: number | null;
  lastRun?: { n: number; at: number; outcome: ScheduleOutcome };
  workspace: string;
  here: boolean;
};
export type ScheduleRun = { n: number; startedAt: number; endedAt?: number; outcome: ScheduleOutcome; session?: string; text: string };

export type UsageTotals = { calls: number; input: number; output: number; toolCalls: number };
export type SessionStats = UsageTotals & { session: string; lastAt: number; models: string[] };
export type FolderStats = UsageTotals & { workspace: string; sessions: SessionStats[] };
export type AnalyticsReply = {
  enabled: boolean;
  totals: UsageTotals;
  tools: { tool: string; count: number; errors: number }[];
  folders: (FolderStats & { here: boolean })[];
  error?: string;
};

export type McpServerInfo = {
  name: string;
  source: "user" | "project";
  // stdio
  command?: string;
  args?: string[];
  envKeys?: string[];
  // remote (streamable HTTP)
  url?: string;
  headerKeys?: string[];
  loggedIn?: boolean;
  status: "off" | "starting" | "ready" | "error" | "login";
  error?: string;
  tools?: number;
  authUrl?: string; // with status "login": where to sign in
  enabled: boolean;
};
export type McpReply = { servers: McpServerInfo[]; problems: string[]; message?: string; error?: string };

export type ProviderInfo = {
  id: string;
  type: string;
  baseUrl: string;
  remote: boolean;
  key: "none" | "env" | "saved";
  keyEnv?: string;
  keyMissing?: boolean;
  models: string[] | null;
  usable: number;
  error?: string;
};
// hint: what goes after the name, e.g. "[on|off]", shown as ghost text while the arguments are still empty.
export type Suggestion = { name: string; description: string; kind: "command" | "skill"; hint?: string };

export type SetupReply = { needed: boolean; types: string[]; providers: ProviderInfo[]; models: ModelInfo[]; suggested?: string; error?: string };
