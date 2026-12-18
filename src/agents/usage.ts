import { Conversation, current } from "../conversation.js";
import { NUM_CTX } from "../providers/ollama.js";

const CHARS_PER_TOKEN = 4;

// Tokens of the last call of the conversation's main agent: input = full prompt (history included).
export const setLastUsage = (input: number, output: number): void => {
  current().lastUsage = { input, output };
};

export function contextUsage(conversation: Conversation): { used: number; total: number; estimated: boolean } {
  const last = conversation.lastUsage;
  if (last) return { used: last.input + last.output, total: NUM_CTX, estimated: false };
  const chars = conversation.messages.reduce((sum, m) => sum + (m.content?.length ?? 0), 0);
  return { used: Math.round(chars / CHARS_PER_TOKEN), total: NUM_CTX, estimated: true };
}
