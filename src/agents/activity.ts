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

// Gli argomenti dei tool (es. il contenuto di un file) restano interi più a lungo del testo, perché la pagina li mostra espandibili.
function clipData(data: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(data, (_key, value) => (typeof value === "string" ? clip(value, DATA_MAX_CHARS) : value)));
}

// Un solo punto di uscita: l'evento va nel file della sessione e alle pagine web collegate.
function record(event: ActivityEvent): void {
  const conversation = current();
  // Dopo un cambio di sessione gli agenti fermati stanno ancora chiudendo: i loro ultimi eventi non sono della sessione nuova.
  if (event.agent !== MAIN_AGENT_ID && !conversation.agents.has(event.agent)) return;
  fs.appendFileSync(sessionFile(conversation.sessionId), JSON.stringify(event) + "\n");
  publish({ type: "event", conversation, event });
  stateChanged();
}

// Il dialogo resta intero: si copia dalla pagina e si ripristina con /session.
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
    text: DIALOGUE.includes(kind) ? text : clip(text, LOG_MAX_CHARS),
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
