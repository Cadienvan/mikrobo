import { contextUsage } from "#agents/usage.js";
import { Command } from "./models.js";

const BAR_WIDTH = 20;

export const context: Command = {
  name: "context",
  description: "Mostra quanto contesto dell'agente principale è occupato",
  details: ["barra e percentuale di token usati sulla finestra del modello"],
  async run(_args, { conversation }) {
    const { used, total, estimated } = contextUsage(conversation);
    const ratio = Math.min(used / total, 1);
    const filled = Math.round(ratio * BAR_WIDTH);
    const bar = "█".repeat(filled) + "░".repeat(BAR_WIDTH - filled);
    const source = estimated ? "stima dai caratteri (nessuna risposta ancora)" : "dall'ultima risposta del modello";

    return `Contesto: \`${bar}\` ${Math.round(ratio * 100)}% — ${used} / ${total} token\n(${source}; messaggi: ${conversation.messages.length})`;
  },
};
