import { contextUsage } from "#agents/usage.js";
import { Command } from "./models.js";

const BAR_WIDTH = 20;

export const context: Command = {
  name: "context",
  description: "Show how much of the main agent's context is in use",
  details: ["bar and percentage of tokens used out of the model's window"],
  async run(_args, { conversation }) {
    const { used, total, estimated } = contextUsage(conversation);
    const ratio = Math.min(used / total, 1);
    const filled = Math.round(ratio * BAR_WIDTH);
    const bar = "█".repeat(filled) + "░".repeat(BAR_WIDTH - filled);
    const source = estimated ? "estimated from characters (no response yet)" : "from the model's last response";

    return `Context: \`${bar}\` ${Math.round(ratio * 100)}% — ${used} / ${total} tokens\n(${source}; messages: ${conversation.messages.length})`;
  },
};
