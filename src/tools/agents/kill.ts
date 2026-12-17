import { getSubAgent, isActive, killSubAgent } from "#agents/registry.js";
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
    if (!target) throw new Error(`Agent "${id}" does not exist`);
    if (!isActive(target)) return `Agent "${id}" had already ended (${target.status})`;
    killSubAgent(id);
    return `Agent "${id}" stopped`;
  },
});
