import * as fs from "node:fs";
import { sessionFile } from "./sessions.js";
import { clearThinkingLine } from "./thinking.js";
import { MAIN_AGENT_ID } from "./constants.js";

export type ActivityKind = "user" | "assistant" | "tool" | "message" | "spawn" | "status" | "approval" | "command" | "thinking" | "usage";

export type ActivityEvent = {
  ts: string;
  agent: string;
  kind: ActivityKind;
  text: string;
  to?: string;
  tokens?: { input: number; output: number };
  source?: "web";
};


const GREY = "\x1b[90m";
const RESET = "\x1b[0m";
const TERMINAL_MAX_CHARS = 140;
const LOG_MAX_CHARS = 4000;

function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > TERMINAL_MAX_CHARS ? `${flat.slice(0, TERMINAL_MAX_CHARS)}…` : flat;
}

function render(event: ActivityEvent): void {
  const { agent, kind, text, to, tokens, source } = event;

  if (kind === "thinking") return;
  clearThinkingLine();
  if (kind === "usage") {
    return console.log(`${GREY}  ${agent} token: ${tokens?.input ?? 0} in · ${tokens?.output ?? 0} out${RESET}`);
  }

  if (agent === MAIN_AGENT_ID && kind === "assistant") return console.log(`\nAgente: ${text}`);
  if (kind === "command") return console.log(`\n${text}`);
  if (kind === "user" && source === "web") return console.log(`\nTu (web): ${text}`);
  if (kind === "user" || kind === "approval") return;

  const grey = (line: string) => console.log(`${GREY}  ${line}${RESET}`);
  if (kind === "tool") return grey(`${agent} → ${oneLine(text)}`);
  if (kind === "message") return grey(`${agent} ▸ ${to}: ${oneLine(text)}`);
  if (kind === "spawn") return grey(`${agent} avviato: ${oneLine(text)}`);
  if (kind === "status") return grey(`${agent} ${text}`);
  grey(`${agent}: ${oneLine(text)}`);
}

// Un solo punto di uscita: l'evento va nel file (letto dalla UI) e nel terminale (grigio per i sub-agent).
export function emit(agent: string, kind: ActivityKind, text: string, to?: string, source?: "web"): void {
  const event: ActivityEvent = {
    ts: new Date().toISOString(),
    agent,
    kind,
    text: text.length > LOG_MAX_CHARS ? `${text.slice(0, LOG_MAX_CHARS)}…` : text,
    ...(to ? { to } : {}),
    ...(source ? { source } : {}),
  };
  fs.appendFileSync(sessionFile(), JSON.stringify(event) + "\n");
  render(event);
}

export function emitThinking(agent: string, on: boolean): void {
  emit(agent, "thinking", on ? "on" : "off");
}

export function emitUsage(agent: string, input: number, output: number): void {
  const event: ActivityEvent = { ts: new Date().toISOString(), agent, kind: "usage", text: "", tokens: { input, output } };
  fs.appendFileSync(sessionFile(), JSON.stringify(event) + "\n");
  render(event);
}
