import { NUM_CTX } from "#agents/constants.js";
import { getLastUsage } from "#agents/usage.js";
import { Command } from "./models.js";

const BAR_WIDTH = 20;
const CHARS_PER_TOKEN = 4;

export const context: Command = {
  name: "context",
  description: "Mostra quanto contesto dell'agente principale è occupato",
  details: ["barra e percentuale di token usati sulla finestra del modello"],
  async run(_args, ctx) {
    const last = getLastUsage();
    const estimate = Math.round(
      ctx.messages.reduce((sum, m) => sum + (m.content?.length ?? 0), 0) / CHARS_PER_TOKEN
    );
    const used = last ? last.input + last.output : estimate;
    const ratio = Math.min(used / NUM_CTX, 1);
    const filled = Math.round(ratio * BAR_WIDTH);
    const bar = "█".repeat(filled) + "░".repeat(BAR_WIDTH - filled);
    const source = last ? "dall'ultima risposta del modello" : "stima dai caratteri (nessuna risposta ancora)";

    return `Contesto: \`${bar}\` ${Math.round(ratio * 100)}% — ${used} / ${NUM_CTX} token\n(${source}; messaggi: ${ctx.messages.length})`;
  },
};
