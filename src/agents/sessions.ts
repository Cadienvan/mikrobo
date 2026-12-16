import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { Message } from "ollama";
import { DATA_DIR, MAIN_AGENT_ID } from "./constants.js";

export type SessionInfo = { id: string; startedAt: string; turns: number; preview: string; updatedAt: number };

const SESSIONS_DIR = path.join(DATA_DIR, "sessions");
const LIST_LIMIT = 30;
const PREVIEW_CHARS = 60;

let currentId = "";

export const getSessionId = (): string => currentId;
export const sessionFile = (id = currentId): string => path.join(SESSIONS_DIR, `${id}.jsonl`);

export function newSession(): string {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  currentId = randomBytes(4).toString("hex");
  fs.writeFileSync(sessionFile(), "");
  return currentId;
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

// Il testo salvato è quello mostrato all'utente (troncato a LOG_MAX_CHARS, senza tool call): il resume ripristina il dialogo, non lo stato dei tool.
export function resumeSession(prefix: string): { id: string; messages: Message[] } | string {
  const matches = fs.existsSync(SESSIONS_DIR)
    ? fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith(".jsonl") && f.startsWith(prefix))
    : [];
  if (!prefix || matches.length === 0) return `Sessione non trovata: ${prefix}`;
  if (matches.length > 1) return `ID ambiguo: ${prefix}`;

  const id = matches[0].slice(0, -".jsonl".length);
  const messages: Message[] = [];
  for (const e of readEvents(id)) {
    if (isMainTurn(e, "user")) messages.push({ role: "user", content: e.text });
    else if (isMainTurn(e, "assistant")) messages.push({ role: "assistant", content: e.text });
  }
  currentId = id;
  return { id, messages };
}
