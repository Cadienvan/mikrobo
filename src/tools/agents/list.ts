import { listSubAgents } from "#agents/registry.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "agent_list",
  description: "Lists the spawned sub-agents with their status (running, idle: waiting for your reply, finished: result delivered and closed, error, killed)",
  parameters: {
    properties: {},
  },
  exec: async () => {
    const agents = listSubAgents().map(({ id, status, model, effort, startedAt, prompt, tier, error }) => ({
      id,
      model,
      effort: effort ?? null,
      tier: tier ?? null,
      status,
      ...(error ? { error } : {}),
      startedAt,
      prompt: prompt.length > 100 ? `${prompt.slice(0, 100)}…` : prompt,
    }));
    return agents.length ? JSON.stringify(agents, null, 2) : "Nessun agente spawnato";
  },
});
