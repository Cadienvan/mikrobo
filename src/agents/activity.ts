import * as fs from "node:fs";
import { current } from "../conversation.js";
import { publish, stateChanged } from "../hub.js";
import { MAIN_AGENT_ID } from "./constants.js";
import { sessionFile } from "./sessions.js";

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

const LOG_MAX_CHARS = 4000;
const DATA_MAX_CHARS = 20_000;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

// Tool arguments (e.g. a file's content) stay whole longer than the text, because the page shows them as expandable.
function clipData(data: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(data, (_key, value) => (typeof value === "string" ? clip(value, DATA_MAX_CHARS) : value)));
}

// A single exit point: the event goes to the session file and to the connected web pages.
function record(event: ActivityEvent): void {
  const conversation = current();
  // After a session switch the stopped agents are still shutting down: their last events do not belong to the new session.
  if (event.agent !== MAIN_AGENT_ID && !conversation.agents.has(event.agent)) return;
  fs.appendFileSync(sessionFile(conversation.sessionId), JSON.stringify(event) + "\n");
  publish({ type: "event", conversation, event });
  stateChanged();
}

// The dialogue stays whole: it is copied from the page and restored with /session.
const DIALOGUE: ActivityKind[] = ["user", "assistant", "answer"];

export function emit(
  agent: string,
  kind: ActivityKind,
  text: string,
  to?: string,
  source?: "web",
  data?: Record<string, unknown>
): void {
  const event: ActivityEvent = {
    ts: new Date().toISOString(),
    agent,
    kind,
    text: DIALOGUE.includes(kind) ? text : clip(text, kind === "reasoning" ? DATA_MAX_CHARS : LOG_MAX_CHARS),
    ...(to ? { to } : {}),
    ...(source ? { source } : {}),
    ...(data ? { data: clipData(data) } : {}),
  };
  record(event);
}

export function emitThinking(agent: string, on: boolean): void {
  emit(agent, "thinking", on ? "on" : "off");
}

export function emitUsage(agent: string, input: number, output: number): void {
  record({ ts: new Date().toISOString(), agent, kind: "usage", text: "", tokens: { input, output } });
}
