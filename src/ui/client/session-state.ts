import type { ActivityEvent, ResetMessage, StateMessage, StreamMessage, TabInfo, TodoItem } from "./protocol.js";

export const MAIN = "main";
export const FINISHED_STATUSES = ["finished", "error", "killed"];

export type TimelineItem =
  | { kind: "message"; id: number; role: "user" | "assistant" | "command"; text: string }
  | { kind: "tool"; id: number; name: string; args: Record<string, unknown> | null; raw: string; startedAt: string; ms: number | null; result: { text: string; error: boolean } | null }
  | { kind: "note"; id: number; text: string; tone?: NoteTone }
  | { kind: "message-note"; id: number; label: string; text: string }
  | { kind: "answer"; id: number; agent: string; question: string; text: string; via: string | null }
  | { kind: "reasoning"; id: number; text: string; seconds: number | null };

// What an approval note says happened: a request, or the user's answer to it.
export type NoteTone = "asked" | "approved" | "denied";
export const approvalTone = (text: string): NoteTone =>
  text.startsWith("approved") ? "approved" : text.startsWith("denied") ? "denied" : "asked";

type NewItem = TimelineItem extends infer T ? (T extends unknown ? Omit<T, "id"> : never) : never;

export type AgentRecord = {
  id: string;
  prompt: string;
  model: string;
  tier: string | null;
  effort: string | null;
  status: string;
  reason: string;
  thinking: boolean;
  thinkingSince: string | null;
  todo: TodoItem[];
  input: number;
  output: number;
  log: TimelineItem[];
};

export type SessionState = {
  loaded: boolean;
  tab: string | null;
  session: string | null;
  main: TimelineItem[];
  mainThinking: boolean;
  mainThinkingSince: string | null;
  mainTodo: TodoItem[];
  agents: Record<string, AgentRecord>;
  agentOrder: string[];
  totals: { input: number; output: number };
  partials: Record<string, string>;
  reasoningPartials: Record<string, string>;
  server: StateMessage | null;
  toolIndex: Record<string, { owner: string; index: number }>;
  nextId: number;
};

export function initialState(): SessionState {
  return {
    loaded: false,
    tab: null,
    session: null,
    main: [],
    mainThinking: false,
    mainThinkingSince: null,
    mainTodo: [],
    agents: {},
    agentOrder: [],
    totals: { input: 0, output: 0 },
    partials: {},
    reasoningPartials: {},
    server: null,
    toolIndex: {},
    nextId: 1,
  };
}

const MESSAGE_TYPES: Record<string, string> = { question: " · question", result: " · final result", error: " · error", reopen: " · new work", end: " · end" };

// One mutable working copy per batch: every collection touched is copied first, so earlier states stay intact.
class Draft {
  s: SessionState;
  private copied = new Set<string>();

  constructor(state: SessionState) {
    this.s = { ...state };
  }

  private once(key: string, copy: () => void) {
    if (this.copied.has(key)) return;
    this.copied.add(key);
    copy();
  }

  mainList(): TimelineItem[] {
    this.once("main", () => (this.s.main = [...this.s.main]));
    return this.s.main;
  }

  agent(id: string): AgentRecord {
    this.once("agents", () => (this.s.agents = { ...this.s.agents }));
    this.once(`agent:${id}`, () => (this.s.agents[id] = { ...this.s.agents[id], log: [...this.s.agents[id].log] }));
    return this.s.agents[id];
  }

  partials(): Record<string, string> {
    this.once("partials", () => (this.s.partials = { ...this.s.partials }));
    return this.s.partials;
  }

  reasoningPartials(): Record<string, string> {
    this.once("reasoningPartials", () => (this.s.reasoningPartials = { ...this.s.reasoningPartials }));
    return this.s.reasoningPartials;
  }

  toolIndex(): SessionState["toolIndex"] {
    this.once("toolIndex", () => (this.s.toolIndex = { ...this.s.toolIndex }));
    return this.s.toolIndex;
  }

  list(owner: string): TimelineItem[] {
    return owner === MAIN ? this.mainList() : this.agent(owner).log;
  }

  push(owner: string, item: NewItem): number {
    const list = this.list(owner);
    list.push({ ...item, id: this.s.nextId++ } as TimelineItem);
    return list.length - 1;
  }

  ensureAgent(id: string, prompt = "", config?: { model: string; tier: string | null; effort: string | null }): AgentRecord {
    if (!this.s.agents[id]) {
      this.once("agents", () => (this.s.agents = { ...this.s.agents }));
      this.copied.add(`agent:${id}`);
      this.s.agents[id] = {
        id,
        prompt,
        model: config?.model ?? "",
        tier: config?.tier ?? null,
        effort: config?.effort ?? null,
        status: "running",
        reason: "",
        thinking: false,
        thinkingSince: null,
        todo: [],
        input: 0,
        output: 0,
        log: [],
      };
      this.s.agentOrder = [...this.s.agentOrder, id];
    }
    return this.agent(id);
  }

  dropPartials(agent: string) {
    if (agent in this.s.partials) delete this.partials()[agent];
    if (agent in this.s.reasoningPartials) delete this.reasoningPartials()[agent];
  }

  setThinking(agent: string, on: boolean, ts: string | null) {
    if (agent !== MAIN && !this.s.agents[agent]) return;
    if (!on) this.dropPartials(agent);
    if (agent === MAIN) {
      this.s.mainThinking = on;
      if (on) this.s.mainThinkingSince = ts;
    } else {
      const entry = this.agent(agent);
      entry.thinking = on;
      if (on) entry.thinkingSince = ts;
    }
  }

  event(e: ActivityEvent) {
    const data = e.data ?? {};
    if (e.kind === "thinking") return this.setThinking(e.agent, e.text === "on", e.ts);
    if (e.kind === "usage") {
      if (!e.tokens) return;
      this.s.totals = { input: this.s.totals.input + e.tokens.input, output: this.s.totals.output + e.tokens.output };
      if (e.agent !== MAIN && this.s.agents[e.agent]) {
        const entry = this.agent(e.agent);
        entry.input += e.tokens.input;
        entry.output += e.tokens.output;
      }
      return;
    }
    if (e.kind === "spawn") {
      this.ensureAgent(e.agent, e.text, {
        model: e.to ?? "",
        tier: typeof data.tier === "string" ? data.tier : null,
        effort: typeof data.effort === "string" ? data.effort : null,
      });
      return;
    }
    if (e.kind === "todo") {
      const items = Array.isArray(data.items) ? (data.items as TodoItem[]) : [];
      if (e.agent === MAIN) this.s.mainTodo = items;
      else this.ensureAgent(e.agent).todo = items;
      return;
    }
    if (e.kind === "tool_result") {
      const where = this.s.toolIndex[`${e.agent}:${String(data.call)}`];
      if (!where) return;
      const list = this.list(where.owner);
      const item = list[where.index];
      if (item?.kind !== "tool") return;
      const ms = Date.parse(e.ts) - Date.parse(item.startedAt);
      list[where.index] = { ...item, ms: Number.isFinite(ms) ? Math.max(0, ms) : null, result: { text: e.text, error: Boolean(data.error) } };
      return;
    }
    if (e.kind === "config") return;
    if (e.kind === "answer") {
      this.push(MAIN, {
        kind: "answer",
        agent: e.agent,
        question: String(data.question ?? ""),
        text: e.text,
        via: typeof data.via === "string" ? data.via : null,
      });
      return;
    }

    const isMain = e.agent === MAIN;
    if (!isMain) this.ensureAgent(e.agent);
    const owner = e.agent;

    if (e.kind === "status") {
      if (isMain) return;
      const entry = this.agent(owner);
      entry.status = e.text;
      entry.reason = typeof data.reason === "string" ? data.reason : "";
      return;
    }
    if (e.kind === "reasoning") {
      if (!e.text) return;
      if (owner in this.s.reasoningPartials) delete this.reasoningPartials()[owner];
      const since = isMain ? this.s.mainThinkingSince : this.s.agents[owner].thinkingSince;
      const seconds = since ? Math.max(0, Math.round((Date.parse(e.ts) - Date.parse(since)) / 1000)) : null;
      this.push(owner, { kind: "reasoning", text: e.text, seconds: Number.isFinite(seconds) ? seconds : null });
      return;
    }
    if (e.kind === "approval") return void this.push(owner, { kind: "note", text: e.text, tone: approvalTone(e.text) });
    if (e.kind === "tool") {
      const call = data.call;
      const args = data.args && typeof data.args === "object" ? (data.args as Record<string, unknown>) : {};
      const index = this.push(owner, { kind: "tool", name: e.text, args: call ? args : null, raw: e.text, startedAt: e.ts, ms: null, result: null });
      if (call) this.toolIndex()[`${e.agent}:${String(call)}`] = { owner, index };
      return;
    }
    if (e.kind === "message") {
      const from = typeof data.from === "string" ? data.from : e.agent; // another session writing to this tab's main
      const label = `${from} → ${e.to}${MESSAGE_TYPES[String(data.type)] ?? ""}`;
      this.push(owner, { kind: "message-note", label, text: e.text });
      const peer = e.to === MAIN ? MAIN : e.to && this.s.agents[e.to] ? e.to : null;
      if (peer && peer !== owner) this.push(peer, { kind: "message-note", label, text: e.text });
      return;
    }
    if (isMain && (e.kind === "user" || e.kind === "assistant" || e.kind === "command")) {
      this.push(MAIN, { kind: "message", role: e.kind, text: e.text });
      return;
    }
    if (!isMain && e.kind === "assistant") this.push(owner, { kind: "message", role: "assistant", text: e.text });
  }

  delta(agent: string, text: string, reasoning: boolean) {
    if (agent !== MAIN && !this.s.agents[agent]) return;
    const target = reasoning ? this.reasoningPartials() : this.partials();
    target[agent] = (target[agent] ?? "") + text;
  }

  reset(m: ResetMessage) {
    const fresh = initialState();
    this.s = { ...fresh, loaded: true, tab: m.tab, session: m.session, server: this.s.server };
    this.copied = new Set(["main", "agents", "partials", "reasoningPartials", "toolIndex"]);
    for (const e of m.events) this.event(e);
    // If MIKROBO shut down mid-work, the file holds agents and "thinking" that never ended.
    if (!m.busy) this.setThinking(MAIN, false, null);
    for (const id of this.s.agentOrder) {
      const entry = this.s.agents[id];
      if (FINISHED_STATUSES.includes(entry.status) || m.activeAgents.includes(id)) continue;
      this.setThinking(id, false, null);
      this.agent(id).status = "killed";
    }
    for (const [agent, text] of Object.entries(m.partials ?? {})) this.delta(agent, text, false);
  }
}

export function normalizeTab(tab: Partial<TabInfo> & { id: string }): TabInfo {
  const pending = tab.pending ?? 0;
  return {
    id: tab.id,
    session: tab.session ?? "",
    title: tab.title ?? "",
    busy: tab.busy ?? false,
    pending,
    approvals: tab.approvals ?? pending,
    questions: tab.questions ?? 0,
    error: tab.error ?? null,
    model: tab.model ?? "",
    effort: tab.effort ?? null,
    tier: tab.tier ?? null,
    auto: tab.auto ?? "off",
  };
}

export function reduce(state: SessionState, messages: StreamMessage[]): SessionState {
  if (!messages.length) return state;
  const draft = new Draft(state);
  for (const m of messages) {
    if (m.type === "reset") draft.reset(m);
    else if (m.type === "state") draft.s.server = { ...m, tabs: m.tabs.map(normalizeTab) };
    else if (m.type === "event") draft.event(m.event);
    else if (m.type === "delta") draft.delta(m.agent, m.text, m.reasoning === true);
  }
  return draft.s;
}

export function activeAgents(state: SessionState): AgentRecord[] {
  return state.agentOrder.map((id) => state.agents[id]).filter((a) => !FINISHED_STATUSES.includes(a.status)).reverse();
}

export function finishedAgents(state: SessionState): AgentRecord[] {
  return state.agentOrder.map((id) => state.agents[id]).filter((a) => FINISHED_STATUSES.includes(a.status)).reverse();
}
