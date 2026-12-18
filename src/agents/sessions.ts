import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import type { Message } from "../providers/types.js";
import { answerNote } from "../questions.js";
import { ModelConfig, isEffort } from "../config.js";
import { MAIN_AGENT_ID } from "./constants.js";
import { DATA_DIR } from "../user-dir.js";

export type SessionInfo = { id: string; startedAt: string; turns: number; preview: string; updatedAt: number };

const SESSIONS_DIR = path.join(DATA_DIR, "sessions");
const LIST_LIMIT = 30;
const PREVIEW_CHARS = 60;

export const sessionFile = (id: string): string => path.join(SESSIONS_DIR, `${id}.jsonl`);
// Beside the log, the folder the session was opened in: sessions belong to their workspace.
const metaFile = (id: string): string => path.join(SESSIONS_DIR, `${id}.json`);

export function newSession(workspace: string): string {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  const id = randomBytes(4).toString("hex");
  fs.writeFileSync(sessionFile(id), "");
  fs.writeFileSync(metaFile(id), JSON.stringify({ workspace }));
  return id;
}

function readMeta(id: string): Record<string, unknown> {
  try {
    const meta = JSON.parse(fs.readFileSync(metaFile(id), "utf-8"));
    return meta && typeof meta === "object" ? meta : {};
  } catch {
    return {};
  }
}

// Sessions saved before the workspace was recorded have none: they belong to no folder.
function sessionWorkspace(id: string): string | undefined {
  const { workspace } = readMeta(id);
  return typeof workspace === "string" ? workspace : undefined;
}

const isArchived = (id: string): boolean => readMeta(id).archived === true;

const idsIn = (workspace: string): string[] =>
  fs.existsSync(SESSIONS_DIR)
    ? fs
        .readdirSync(SESSIONS_DIR)
        .filter((f) => f.endsWith(".jsonl"))
        .map((f) => f.slice(0, -".jsonl".length))
        .filter((id) => sessionWorkspace(id) === workspace)
    : [];

function readEvents(id: string): any[] {
  return fs
    .readFileSync(sessionFile(id), "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

// Slash commands are recorded as "user" events but are not part of the conversation.
const isMainTurn = (e: any, kind: "user" | "assistant") =>
  e.agent === MAIN_AGENT_ID && e.kind === kind && !(kind === "user" && e.text.startsWith("/"));

export function listSessions(workspace: string): SessionInfo[] {
  const sessions: SessionInfo[] = [];
  for (const id of idsIn(workspace)) {
    if (isArchived(id)) continue;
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

// The saved text is what the user saw (no tool calls): resuming restores the dialogue, not the tools' state.
// It does not switch anyone's session: the caller does.
// Only the workspace's own sessions: one from another folder is not found here.
export function readSession(prefix: string, workspace: string): SavedSession | string {
  const matches = idsIn(workspace).filter((id) => id.startsWith(prefix));
  if (!prefix || matches.length === 0) return `Session not found: ${prefix}`;
  if (matches.length > 1) return `Ambiguous ID: ${prefix}`;

  const id = matches[0];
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

// The exact id of one of the workspace's sessions, or undefined: archive and delete take no prefix.
const ownId = (id: string, workspace: string): string | undefined => (idsIn(workspace).includes(id) ? id : undefined);

// Archiving only hides the session from the lists: its log stays, and /session <id> still opens it.
export function archiveSession(id: string, workspace: string): boolean {
  const own = ownId(id, workspace);
  if (!own) return false;
  fs.writeFileSync(metaFile(own), JSON.stringify({ ...readMeta(own), archived: true }));
  return true;
}

// Deleting removes the log (the transcript) and its metadata: the session cannot be opened again.
export function deleteSession(id: string, workspace: string): boolean {
  const own = ownId(id, workspace);
  if (!own) return false;
  fs.rmSync(sessionFile(own), { force: true });
  fs.rmSync(metaFile(own), { force: true });
  return true;
}
