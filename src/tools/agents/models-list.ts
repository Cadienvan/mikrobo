import ollama from "ollama";
import { getModel } from "#agents/model.js";
import { TIERS, loadConfig } from "#config.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "models_list",
  description:
    "Lists the Ollama models installed locally and the tier configured by the user for each (high, medium, low). " +
    "Use it to choose the model of a sub-agent before agent_spawn.",
  parameters: { properties: {} },
  exec: async () => {
    const { models } = await ollama.list();
    const tiers = loadConfig().models;
    return JSON.stringify(
      {
        current: getModel(),
        tiers: Object.fromEntries(TIERS.map((t) => [t, tiers[t] ?? null])),
        installed: models.map((m) => m.name),
      },
      null,
      2
    );
  },
});
