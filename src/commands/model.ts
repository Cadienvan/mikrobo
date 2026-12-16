import { CatalogModel, listCatalog, modelIssue } from "#agents/catalog.js";
import { getEffort, getModel, setEffort, setModel } from "#agents/model.js";
import { EFFORTS, TIERS, Effort, Tier, isEffort, loadConfig, setTierConfig } from "#config.js";
import { Command } from "./models.js";

type Parsed = { words: string[]; tier?: string; effort?: string };

function parseFlags(args: string): Parsed {
  const tokens = args.trim().split(/\s+/).filter(Boolean);
  const parsed: Parsed = { words: [] };
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === "--tier") parsed.tier = tokens[++i] ?? "";
    else if (tokens[i] === "--effort") parsed.effort = tokens[++i] ?? "";
    else parsed.words.push(tokens[i]);
  }
  return parsed;
}

// "default" toglie l'impostazione e lascia decidere al modello.
export function applyEffort(effort: string, tier?: string): string {
  if (tier !== undefined && !TIERS.includes(tier as Tier)) return `Tier non valido: ${tier || "(mancante)"}. Usa ${TIERS.join(", ")}.`;
  if (effort !== "default" && !isEffort(effort)) return `Effort non valido: ${effort || "(mancante)"}. Usa ${EFFORTS.join(", ")}, default.`;

  const value = effort === "default" ? undefined : (effort as Effort);
  if (tier) {
    setTierConfig(tier as Tier, { effort: value ?? null });
    return `Tier ${tier}: effort ${value ?? "default"}`;
  }
  setEffort(value);
  return `Effort attivo: ${value ?? "default"}`;
}

export function describeConfig(catalog: CatalogModel[]): string {
  const tiers = loadConfig().models;
  const list = catalog
    .map(({ name: n, issue }) => {
      const labels = [issue ? `non utilizzabile: ${issue}` : "", n === getModel() ? "in uso" : "", ...TIERS.filter((t) => tiers[t]?.model === n)].filter(Boolean);
      return `- ${n}${labels.length ? ` (${labels.join(", ")})` : ""}`;
    })
    .join("\n");
  const tierRows = TIERS.map((t) => `- ${t}: ${tiers[t]?.model ?? "(modello attivo)"} · effort ${tiers[t]?.effort ?? "default"}`).join("\n");
  return `Modelli disponibili:\n${list || "(nessuno)"}\n\nIn uso: ${getModel()} · effort ${getEffort() ?? "default"}\n\nTier dei sub-agent:\n${tierRows}`;
}

export const model: Command = {
  name: "model",
  description: "Elenca i modelli Ollama, cambia modello o effort, o configura un tier dei sub-agent",
  usage: "/model [nome] [--tier high|medium|low] [--effort off|low|medium|high|default]",
  details: [
    "`/model`: modelli installati, quello in uso, i tier con modello ed effort",
    "`/model <nome>`: questa tab passa a quel modello (solo modelli che supportano i tool)",
    "`/model <nome> --tier high|medium|low`: assegna il modello a un tier, usato dai sub-agent (non cambia il modello attivo)",
    "`--effort off|low|medium|high|default`: livello di ragionamento (`think` di Ollama), per il modello in uso o per il tier indicato",
  ],
  async run(args) {
    const catalog = await listCatalog();
    const { words, tier, effort } = parseFlags(args);
    const wanted = words.join(" ");

    if (tier !== undefined && !TIERS.includes(tier as Tier)) {
      return `Tier non valido: ${tier || "(mancante)"}. Usa ${TIERS.join(", ")}.`;
    }
    if (effort !== undefined && effort !== "default" && !isEffort(effort)) {
      return `Effort non valido: ${effort || "(mancante)"}. Usa ${EFFORTS.join(", ")}, default.`;
    }

    if (!wanted && effort === undefined) {
      if (tier) return "Indica il modello o l'effort: `/model <nome> --tier high`, `/model --tier high --effort low`.";
      return `${describeConfig(catalog)}\n\nUsa \`/model <nome>\` per cambiare, \`/model <nome> --tier high|medium|low\` per un tier, \`--effort\` per il ragionamento.`;
    }

    const results: string[] = [];
    if (wanted) {
      const issue = modelIssue(catalog, wanted);
      if (issue) return `Modello non utilizzabile (${issue}): ${wanted}. Usa \`/model\` per la lista.`;
      if (tier) {
        setTierConfig(tier as Tier, { model: wanted });
        results.push(`Tier ${tier}: ${wanted}`);
      } else {
        setModel(wanted);
        results.push(`Modello attivo: ${wanted}`);
      }
    }
    if (effort !== undefined) results.push(applyEffort(effort, tier));
    return results.join("\n");
  },
};

export const effort: Command = {
  name: "effort",
  description: "Mostra o cambia l'effort di ragionamento del modello in uso o di un tier",
  usage: "/effort [off|low|medium|high|default] [--tier high|medium|low]",
  details: [
    "`/effort`: effort attuale del modello in uso e dei tier",
    "`/effort <livello>`: per il modello in uso; con `--tier` per quel tier dei sub-agent",
    "`off` spegne il ragionamento, `default` lascia decidere al modello",
  ],
  async run(args) {
    const { words, tier } = parseFlags(args);
    if (!words.length) {
      const tiers = loadConfig().models;
      return [
        `In uso (${getModel()}): ${getEffort() ?? "default"}`,
        ...TIERS.map((t) => `${t}: ${tiers[t]?.effort ?? "default"}`),
      ].join("\n");
    }
    return applyEffort(words[0], tier);
  },
};
