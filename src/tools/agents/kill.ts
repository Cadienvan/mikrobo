import { getSubAgent, isActive, setStatus } from "#agents/registry.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "agent_kill",
  description: "Stops a running sub-agent: it takes no further steps and reads no more messages",
  parameters: {
    properties: {
      id: { type: "string", description: "Id of the sub-agent to stop (see agent_list)" },
    },
    required: ["id"],
  },
  exec: async ({ id }) => {
    const target = getSubAgent(id);
    if (!target) throw new Error(`L'agente "${id}" non esiste`);
    if (!isActive(target)) return `L'agente "${id}" era già terminato (${target.status})`;
    setStatus(target, "killed");
    target.controller.abort();
    return `Agente "${id}" fermato`;
  },
});
