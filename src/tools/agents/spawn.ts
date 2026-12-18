import { listCatalog } from "#agents/catalog.js";
import { initMailboxes } from "#agents/mailbox.js";
import { getModel } from "#agents/model.js";
import { registerSubAgent } from "#agents/registry.js";
import { runSubAgent } from "#agents/sub-agent.js";
import { resolveTier } from "#agents/tier.js";
import { TIERS, loadConfig } from "#config.js";
import { defineTool } from "#tools/models.js";

// Models fill an optional argument with a placeholder instead of leaving it out: these mean "the current model".
const PLACEHOLDERS = ["", "default", "current", "inherit", "auto", "none", "null"];
const chosen = (value?: string): string | undefined => {
  const trimmed = value?.trim();
  return trimmed && !PLACEHOLDERS.includes(trimmed.toLowerCase()) ? trimmed : undefined;
};

export default defineTool({
  name: "agent_spawn",
  description:
    "Spawns a sub-agent that works on a task in parallel. It returns immediately with the sub-agent id: " +
    "the sub-agent's replies arrive later as messages, and you can write to it with agent_send. " +
    "Pick its model with tier: high for complex reasoning or risky changes, medium for ordinary implementation, " +
    "low for mechanical work such as searching, reading, summarizing. The user has set which model each tier uses. " +
    "Without a tier the current model is used: leave it out, do not pass \"default\".",
  parameters: {
    properties: {
      prompt: { type: "string", description: "Complete instructions for the sub-agent: it does not see this conversation" },
      tier: { type: "string", enum: TIERS, description: "high, medium or low: the model configured by the user for that tier" },
    },
    required: ["prompt"],
  },
  exec: async ({ prompt, tier }, { signal }) => {
    const resolved = resolveTier(await listCatalog(), chosen(tier), loadConfig().models, getModel());
    signal.throwIfAborted();
    if ("error" in resolved) return resolved.error;

    const info = registerSubAgent({ prompt, model: resolved.model, effort: resolved.effort, tier: resolved.tier });
    await initMailboxes(info.id);
    void runSubAgent(info);
    return `Sub-agent ${info.id} started with model ${resolved.model}${resolved.effort ? ` (effort: ${resolved.effort})` : ""}${resolved.note ? `. Warning: ${resolved.note}` : ""}`;
  },
});
