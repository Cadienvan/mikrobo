import { listCatalog, modelIssue, usableNames } from "#agents/catalog.js";
import { initMailboxes } from "#agents/mailbox.js";
import { getModel } from "#agents/model.js";
import { registerSubAgent } from "#agents/registry.js";
import { runSubAgent } from "#agents/sub-agent.js";
import { Effort, TIERS, Tier, loadConfig } from "#config.js";
import { defineTool } from "#tools/models.js";

type Resolved = { model: string; effort?: Effort; tier?: Tier; note?: string } | { error: string };

async function resolveModel(tier?: string, model?: string): Promise<Resolved> {
  const catalog = await listCatalog();

  if (tier && !TIERS.includes(tier as Tier)) return { error: `Tier sconosciuto: ${tier}. Valori: ${TIERS.join(", ")}` };
  const configured = tier ? loadConfig().models[tier as Tier] : undefined;

  if (model) {
    const issue = modelIssue(catalog, model);
    return issue
      ? { error: `Modello non utilizzabile (${issue}): ${model}. Disponibili: ${usableNames(catalog).join(", ")}` }
      : { model, effort: configured?.effort };
  }
  const base = { effort: configured?.effort, tier: tier as Tier | undefined };
  if (!configured?.model) return { ...base, model: getModel() };
  const issue = modelIssue(catalog, configured.model);
  if (!issue) return { ...base, model: configured.model };
  return { ...base, model: getModel(), note: `il modello del tier ${tier}, ${configured.model}, non è utilizzabile (${issue}): usato quello della tab` };
}

export default defineTool({
  name: "agent_spawn",
  description:
    "Spawns a sub-agent that works on a task in parallel. It returns immediately with the sub-agent id: " +
    "the sub-agent's replies arrive later as messages, and you can write to it with agent_send. " +
    "Pick its model with tier (high: complex reasoning or risky changes; medium: ordinary implementation; " +
    "low: mechanical work such as searching, reading, summarizing) or, if needed, an exact model name from models_list. " +
    "Without either, the current model is used.",
  parameters: {
    properties: {
      prompt: { type: "string", description: "Complete instructions for the sub-agent: it does not see this conversation" },
      tier: { type: "string", description: "high, medium or low: the model configured by the user for that tier" },
      model: { type: "string", description: "Exact model name from models_list (overrides tier)" },
    },
    required: ["prompt"],
  },
  exec: async ({ prompt, tier, model }, { signal }) => {
    const resolved = await resolveModel(tier, model);
    signal.throwIfAborted();
    if ("error" in resolved) return resolved.error;

    const info = registerSubAgent({ prompt, model: resolved.model, effort: resolved.effort, tier: resolved.tier });
    await initMailboxes(info.id);
    void runSubAgent(info);
    return `Sub-agent ${info.id} avviato con modello ${resolved.model}${resolved.effort ? ` (effort: ${resolved.effort})` : ""}${resolved.note ? `. Attenzione: ${resolved.note}` : ""}`;
  },
});
