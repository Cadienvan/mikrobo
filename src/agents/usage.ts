import { Conversation, current } from "../conversation.js";
import { loadConfig } from "../config.js";
import { NUM_CTX } from "../providers/ollama.js";
import { splitRef } from "../providers/ref.js";
import { effective } from "./model.js";

const CHARS_PER_TOKEN = 4;

// Tokens of the last call of the conversation's main agent: input = full prompt (history included).
export const setLastUsage = (input: number, output: number): void => {
  current().lastUsage = { input, output };
};

// The window the provider's config declares, else the one MIKROBO asks Ollama for.
function windowOf(conversation: Conversation): number {
  const { providers } = loadConfig();
  const target = splitRef(effective(conversation).model, Object.keys(providers ?? { ollama: 1 }));
  return (target && providers?.[target.provider]?.contextWindow) || NUM_CTX;
}

export function contextUsage(conversation: Conversation): { used: number; total: number; estimated: boolean } {
  const total = windowOf(conversation);
  const last = conversation.lastUsage;
  if (last) return { used: last.input + last.output, total, estimated: false };
  const chars = conversation.messages.reduce((sum, m) => sum + (m.content?.length ?? 0), 0);
  return { used: Math.round(chars / CHARS_PER_TOKEN), total, estimated: true };
}
