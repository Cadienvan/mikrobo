import ollama from "ollama";
import { initMailboxes } from "#agents/mailbox.js";
import { getModel } from "#agents/model.js";
import { registerSubAgent } from "#agents/registry.js";
import { runSubAgent } from "#agents/sub-agent.js";
import { TIERS, Tier, loadConfig } from "#config.js";
import { defineTool } from "#tools/models.js";

async function resolveModel(tier?: string, model?: string): Promise<{ model: string } | { error: string }> {
  const installed = (await ollama.list()).models.map((m) => m.name);

  if (model) {
    return installed.includes(model)
      ? { model }
      : { error: `Modello non installato: ${model}. Disponibili: ${installed.join(", ")}` };
  }
  if (tier) {
    if (!TIERS.includes(tier as Tier)) return { error: `Tier sconosciuto: ${tier}. Valori: ${TIERS.join(", ")}` };
    const configured = loadConfig().models[tier as Tier];
    if (configured && installed.includes(configured)) return { model: configured };
  }
  return { model: getModel() };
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
  exec: async ({ prompt, tier, model }, rl) => {
    const resolved = await resolveModel(tier, model);
    if ("error" in resolved) return resolved.error;

    const info = registerSubAgent(prompt, resolved.model);
    await initMailboxes(info.id);
    void runSubAgent(info, rl);
    return `Sub-agent ${info.id} avviato con modello ${resolved.model}`;
  },
});
