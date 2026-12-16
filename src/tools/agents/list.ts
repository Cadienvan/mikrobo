import { listSubAgents } from "#agents/registry.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "agent_list",
  description: "Lists the spawned sub-agents with their status (running, idle, finished, error)",
  parameters: {
    properties: {},
  },
  exec: async () => {
    const agents = listSubAgents().map(({ id, status, model, startedAt, prompt }) => ({
      id,
      model,
      status,
      startedAt,
      prompt: prompt.length > 100 ? `${prompt.slice(0, 100)}…` : prompt,
    }));
    return agents.length ? JSON.stringify(agents, null, 2) : "Nessun agente spawnato";
  },
});
