import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { Message } from "ollama";
import { answerNote } from "../questions.js";
import { ModelConfig, isEffort } from "../config.js";
import { DATA_DIR, MAIN_AGENT_ID } from "./constants.js";

export type SessionInfo = { id: string; startedAt: string; turns: number; preview: string; updatedAt: number };

const SESSIONS_DIR = path.join(DATA_DIR, "sessions");
const LIST_LIMIT = 30;
const PREVIEW_CHARS = 60;

export const sessionFile = (id: string): string => path.join(SESSIONS_DIR, `${id}.jsonl`);

export function newSession(): string {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  const id = randomBytes(4).toString("hex");
  fs.writeFileSync(sessionFile(id), "");
  return id;
}

function readEvents(id: string): any[] {
  return fs
    .readFileSync(sessionFile(id), "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

// I comandi slash sono registrati come eventi "user" ma non fanno parte della conversazione.
const isMainTurn = (e: any, kind: "user" | "assistant") =>
  e.agent === MAIN_AGENT_ID && e.kind === kind && !(kind === "user" && e.text.startsWith("/"));

export function listSessions(): SessionInfo[] {
  if (!fs.existsSync(SESSIONS_DIR)) return [];
  const sessions: SessionInfo[] = [];
  for (const file of fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith(".jsonl"))) {
    const id = file.slice(0, -".jsonl".length);
    const events = readEvents(id);
    const users = events.filter((e) => isMainTurn(e, "user"));
    if (!users.length) continue;
    const flat = users[0].text.replace(/\s+/g, " ").trim();
    sessions.push({
      id,
      startedAt: events[0].ts,
      turns: users.length,
      preview: flat.length > PREVIEW_CHARS ? `${flat.slice(0, PREVIEW_CHARS)}…` : flat,
      updatedAt: fs.statSync(sessionFile(id)).mtimeMs,
    });
  }
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, LIST_LIMIT);
}

export type SavedSession = { id: string; messages: Message[]; config?: ModelConfig };

// Il testo salvato è quello mostrato all'utente (senza tool call): il resume ripristina il dialogo, non lo stato dei tool.
// Non cambia la sessione di nessuno: lo fa il chiamante.
export function readSession(prefix: string): SavedSession | string {
  const matches = fs.existsSync(SESSIONS_DIR)
    ? fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith(".jsonl") && f.startsWith(prefix))
    : [];
  if (!prefix || matches.length === 0) return `Sessione non trovata: ${prefix}`;
  if (matches.length > 1) return `ID ambiguo: ${prefix}`;

  const id = matches[0].slice(0, -".jsonl".length);
  const messages: Message[] = [];
  let config: ModelConfig | undefined;
  for (const e of readEvents(id)) {
    if (isMainTurn(e, "user")) messages.push({ role: "user", content: e.text });
    else if (isMainTurn(e, "assistant")) messages.push({ role: "assistant", content: e.text });
    else if (e.kind === "answer" && e.agent === MAIN_AGENT_ID) {
      messages.push({ role: "assistant", content: e.data.question }, { role: "user", content: e.text });
    } else if (e.kind === "answer") messages.push({ role: "user", content: answerNote(e.agent, e.data.question, e.text) });
    else if (e.kind === "config" && typeof e.data?.model === "string") {
      config = { model: e.data.model, effort: isEffort(e.data.effort) ? e.data.effort : undefined };
    }
  }
  return { id, messages, config };
}
