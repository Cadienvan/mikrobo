import { Message } from "ollama";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { emit } from "./activity.js";
import { DATA_DIR } from "./constants.js";

export type MailboxDirection = "to-sub" | "to-main";

export type AgentMessage = {
  id: string;
  from: string;
  to: string;
  content: string;
  ts: string;
};

const AGENTS_DIR = path.join(DATA_DIR, "agents");

function mailboxPath(subAgentId: string, direction: MailboxDirection): string {
  return path.join(AGENTS_DIR, subAgentId, `${direction}.jsonl`);
}

export async function initMailboxes(subAgentId: string): Promise<void> {
  await fs.mkdir(path.join(AGENTS_DIR, subAgentId), { recursive: true });
  await Promise.all([
    fs.writeFile(mailboxPath(subAgentId, "to-sub"), ""),
    fs.writeFile(mailboxPath(subAgentId, "to-main"), ""),
  ]);
}

export async function sendMessage(
  subAgentId: string,
  direction: MailboxDirection,
  from: string,
  to: string,
  content: string
): Promise<void> {
  const message: AgentMessage = { id: randomUUID(), from, to, content, ts: new Date().toISOString() };
  await fs.appendFile(mailboxPath(subAgentId, direction), JSON.stringify(message) + "\n");
  emit(from, "message", content, to);
}

// The mailbox is append-only: the reader never touches the file, it only remembers how many lines it has seen.
export function createReader(subAgentId: string, direction: MailboxDirection): () => Promise<AgentMessage[]> {
  let seen = 0;
  return async () => {
    const lines = (await fs.readFile(mailboxPath(subAgentId, direction), "utf-8")).split("\n").filter(Boolean);
    const fresh = lines.slice(seen);
    seen = lines.length;
    return fresh.map((line) => JSON.parse(line));
  };
}

export function toConversationMessage(message: AgentMessage): Message {
  return { role: "user", content: `[messaggio da ${message.from}] ${message.content}` };
}
