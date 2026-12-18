import { listCatalog, usableNames } from "#agents/catalog.js";
import { getEffort, getModel } from "#agents/model.js";
import { TIERS, loadConfig, tierPreset } from "#config.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "models_list",
  description:
    "Lists the models that can use tools, as <provider>/<model>, and the model and reasoning effort (off, low, medium, high) configured by the user for each tier (high, medium, low; a tier that is not set uses medium). " +
    "Use it to choose the model of a sub-agent before agent_spawn.",
  parameters: { properties: {} },
  exec: async () => {
    const tiers = loadConfig().models;
    return JSON.stringify(
      {
        current: { model: getModel(), effort: getEffort() ?? null },
        tiers: Object.fromEntries(TIERS.map((t) => [t, tierPreset(tiers, t) ?? null])),
        available: usableNames(await listCatalog()),
      },
      null,
      2
    );
  },
});
