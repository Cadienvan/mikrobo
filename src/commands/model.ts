import { CatalogModel, findModel, listCatalog, modelIssue } from "#agents/catalog.js";
import { getEffort, getModel, setEffort, setModel } from "#agents/model.js";
import { EFFORTS, TIERS, Effort, Tier, isEffort, loadConfig, setTierConfig, tierPreset } from "#config.js";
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

// "default" clears the setting and lets the model decide.
export function applyEffort(effort: string, tier?: string): string {
  if (tier !== undefined && !TIERS.includes(tier as Tier)) return `Invalid tier: ${tier || "(missing)"}. Use ${TIERS.join(", ")}.`;
  if (effort !== "default" && !isEffort(effort)) return `Invalid effort: ${effort || "(missing)"}. Use ${EFFORTS.join(", ")}, default.`;

  const value = effort === "default" ? undefined : (effort as Effort);
  if (tier) {
    setTierConfig(tier as Tier, { effort: value ?? null });
    return `Tier ${tier}: effort ${value ?? "default"}`;
  }
  setEffort(value);
  return `Active effort: ${value ?? "default"}`;
}

export function describeConfig(catalog: CatalogModel[]): string {
  const tiers = loadConfig().models;
  const list = catalog
    .map(({ name: n, issue }) => {
      const labels = [issue ? `not usable: ${issue}` : "", n === getModel() ? "in use" : "", ...TIERS.filter((t) => tiers[t]?.model === n)].filter(Boolean);
      return `- ${n}${labels.length ? ` (${labels.join(", ")})` : ""}`;
    })
    .join("\n");
  const tierRows = TIERS.map((t) => {
    const preset = tierPreset(tiers, t);
    return `- ${t}: ${preset?.model ?? "(not set)"} · effort ${preset?.effort ?? "default"}${preset && !tiers[t]?.model ? " (as medium)" : ""}`;
  }).join("\n");
  return `Available models:\n${list || "(none)"}\n\nIn use: ${getModel()} · effort ${getEffort() ?? "default"}\n\nSub-agent tiers:\n${tierRows}`;
}

export const model: Command = {
  name: "model",
  description: "List models, switch model or effort, or configure a sub-agent tier",
  usage: "/model [name] [--tier high|medium|low] [--effort off|low|medium|high|default]",
  details: [
    "`/model`: installed models, the one in use, the tiers with model and effort",
    "`/model <name>`: switches this tab to that model, written <provider>/<model> (only models that support tools); the provider can be left out if only one has it",
    "`/model <name> --tier high|medium|low`: assigns the model to a tier, used by sub-agents (does not change the active model)",
    "`--effort off|low|medium|high|default`: reasoning level, for the model in use or for the given tier",
  ],
  async run(args) {
    const catalog = await listCatalog();
    const { words, tier, effort } = parseFlags(args);
    const wanted = words.join(" ");

    if (tier !== undefined && !TIERS.includes(tier as Tier)) {
      return `Invalid tier: ${tier || "(missing)"}. Use ${TIERS.join(", ")}.`;
    }
    if (effort !== undefined && effort !== "default" && !isEffort(effort)) {
      return `Invalid effort: ${effort || "(missing)"}. Use ${EFFORTS.join(", ")}, default.`;
    }

    if (!wanted && effort === undefined) {
      if (tier) return "Specify the model or the effort: `/model <name> --tier high`, `/model --tier high --effort low`.";
      return `${describeConfig(catalog)}\n\nUse \`/model <name>\` to switch, \`/model <name> --tier high|medium|low\` for a tier, \`--effort\` for reasoning.`;
    }

    const results: string[] = [];
    if (wanted) {
      const found = findModel(catalog, wanted);
      if ("error" in found) return found.error;
      const issue = modelIssue(catalog, found.ref);
      if (issue) return `Model not usable (${issue}): ${wanted}. Use \`/model\` for the list.`;
      if (tier) {
        setTierConfig(tier as Tier, { model: found.ref });
        results.push(`Tier ${tier}: ${found.ref}`);
      } else {
        setModel(found.ref);
        results.push(`Active model: ${found.ref}`);
      }
    }
    if (effort !== undefined) results.push(applyEffort(effort, tier));
    return results.join("\n");
  },
};

export const effort: Command = {
  name: "effort",
  description: "Show or change the reasoning effort of the model in use or of a tier",
  usage: "/effort [off|low|medium|high|default] [--tier high|medium|low]",
  details: [
    "`/effort`: current effort of the model in use and of the tiers",
    "`/effort <level>`: for the model in use; with `--tier` for that sub-agent tier",
    "`off` turns reasoning off, `default` lets the model decide",
  ],
  async run(args) {
    const { words, tier } = parseFlags(args);
    if (!words.length) {
      const tiers = loadConfig().models;
      return [
        `In use (${getModel()}): ${getEffort() ?? "default"}`,
        ...TIERS.map((t) => `${t}: ${tiers[t]?.effort ?? "default"}`),
      ].join("\n");
    }
    return applyEffort(words[0], tier);
  },
};
