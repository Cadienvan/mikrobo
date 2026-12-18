import type { Message } from "../providers/types.js";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { current } from "../conversation.js";
import { emit } from "./activity.js";
import { DATA_DIR } from "./constants.js";

export type MailboxDirection = "to-sub" | "to-main";

// "result" and "error" close the agent that sends them; "question" leaves it waiting for the reply.
export type MessageType = "message" | "question" | "result" | "error" | "reopen";

export type AgentMessage = {
  type: MessageType;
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
  content: string,
  type: MessageType = "message"
): Promise<void> {
  const message: AgentMessage = { type, id: randomUUID(), from, to, content, ts: new Date().toISOString() };
  const sender = direction === "to-main" ? current().agents.get(subAgentId) : undefined;
  if (sender) sender.unread++;
  try {
    await fs.appendFile(mailboxPath(subAgentId, direction), JSON.stringify(message) + "\n");
  } catch (err) {
    if (sender) sender.unread--;
    throw err;
  }
  emit(from, "message", content, to, undefined, { type });
}

// The mailbox is append-only: the reader never touches the file, it only remembers how many lines it has seen.
export function createReader(subAgentId: string, direction: MailboxDirection): () => Promise<AgentMessage[]> {
  let seen = 0;
  return async () => {
    const lines = (await fs.readFile(mailboxPath(subAgentId, direction), "utf-8")).split("\n").filter(Boolean);
    const fresh = lines.slice(seen);
    seen = Math.max(seen, lines.length); // two overlapping reads can finish in reverse order
    return fresh.map((line) => JSON.parse(line));
  };
}

const HEADERS: Record<MessageType, (from: string) => string> = {
  message: (from) => `[message from ${from}]`,
  question: (from) => `[question from ${from}, waiting: reply with agent_send]`,
  result: (from) => `[final result from ${from}: work done, agent closed, do not reply]`,
  error: (from) => `[${from} closed with an error]`,
  reopen: (from) => `[new work from ${from}: deliver a new result when done]`,
};

export function toConversationMessage(message: AgentMessage): Message {
  return { role: "user", content: `${HEADERS[message.type](message.from)} ${message.content}` };
}
