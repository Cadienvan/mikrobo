import ollama from "ollama";
import { getModel, setModel } from "#agents/model.js";
import { TIERS, Tier, loadConfig, setTierModel } from "#config.js";
import { Command } from "./models.js";

async function installedModels(): Promise<string[]> {
  const { models } = await ollama.list();
  return models.map((m) => m.name);
}

export const model: Command = {
  name: "model",
  description: "Elenca i modelli Ollama, cambia modello o assegnalo a un tier dei sub-agent",
  usage: "/model [nome] [--tier high|medium|low]",
  details: [
    "`/model`: lista dei modelli installati, con quello in uso e i tier assegnati",
    "`/model <nome>`: la conversazione passa a quel modello",
    "`/model <nome> --tier high|medium|low`: assegna il modello a un tier, usato dai sub-agent (non cambia il modello attivo)",
  ],
  async run(args) {
    const names = await installedModels();
    const tokens = args.trim().split(/\s+/).filter(Boolean);
    const tierFlag = tokens.indexOf("--tier");
    const tier = tierFlag >= 0 ? tokens[tierFlag + 1] : undefined;
    const wanted = tokens.filter((_, i) => i !== tierFlag && i !== tierFlag + 1 || tierFlag < 0).join(" ");

    if (tierFlag >= 0 && !TIERS.includes(tier as Tier)) {
      return `Tier non valido: ${tier ?? "(mancante)"}. Usa ${TIERS.join(", ")}.`;
    }

    if (!wanted) {
      if (tier) return "Indica il modello: `/model <nome> --tier high|medium|low`.";
      const tiers = loadConfig().models;
      const list = names
        .map((n) => {
          const labels = [n === getModel() ? "in uso" : "", ...TIERS.filter((t) => tiers[t] === n)].filter(Boolean);
          return `- ${n}${labels.length ? ` (${labels.join(", ")})` : ""}`;
        })
        .join("\n");
      return `Modelli disponibili:\n${list || "(nessuno)"}\n\nUsa \`/model <nome>\` per cambiare, \`/model <nome> --tier high|medium|low\` per assegnarlo a un tier.`;
    }

    if (!names.includes(wanted)) return `Modello non trovato: ${wanted}. Usa \`/model\` per la lista.`;

    if (tier) {
      setTierModel(tier as Tier, wanted);
      return `Tier ${tier}: ${wanted}`;
    }
    setModel(wanted);
    return `Modello attivo: ${wanted}`;
  },
};
