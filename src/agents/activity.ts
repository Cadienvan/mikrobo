import * as fs from "node:fs";
import * as path from "node:path";
import { MAIN_AGENT_ID } from "./constants.js";

export type ActivityKind = "user" | "assistant" | "tool" | "message" | "spawn" | "status" | "approval";

export type ActivityEvent = {
  ts: string;
  agent: string;
  kind: ActivityKind;
  text: string;
  to?: string;
};

export const ACTIVITY_FILE = path.join(process.cwd(), "data", "activity.jsonl");

const GREY = "\x1b[90m";
const RESET = "\x1b[0m";
const TERMINAL_MAX_CHARS = 140;
const LOG_MAX_CHARS = 4000;

export function resetActivity(): void {
  fs.mkdirSync(path.dirname(ACTIVITY_FILE), { recursive: true });
  fs.writeFileSync(ACTIVITY_FILE, "");
}

function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > TERMINAL_MAX_CHARS ? `${flat.slice(0, TERMINAL_MAX_CHARS)}…` : flat;
}

function render(event: ActivityEvent): void {
  const { agent, kind, text, to } = event;

  if (agent === MAIN_AGENT_ID && kind === "assistant") return console.log(`\nAgente: ${text}`);
  if (kind === "user" || kind === "approval") return;

  const grey = (line: string) => console.log(`${GREY}  ${line}${RESET}`);
  if (kind === "tool") return grey(`${agent} → ${oneLine(text)}`);
  if (kind === "message") return grey(`${agent} ▸ ${to}: ${oneLine(text)}`);
  if (kind === "spawn") return grey(`${agent} avviato: ${oneLine(text)}`);
  if (kind === "status") return grey(`${agent} ${text}`);
  grey(`${agent}: ${oneLine(text)}`);
}

// Un solo punto di uscita: l'evento va nel file (letto dalla UI) e nel terminale (grigio per i sub-agent).
export function emit(agent: string, kind: ActivityKind, text: string, to?: string): void {
  const event: ActivityEvent = {
    ts: new Date().toISOString(),
    agent,
    kind,
    text: text.length > LOG_MAX_CHARS ? `${text.slice(0, LOG_MAX_CHARS)}…` : text,
    ...(to ? { to } : {}),
  };
  fs.appendFileSync(ACTIVITY_FILE, JSON.stringify(event) + "\n");
  render(event);
}
