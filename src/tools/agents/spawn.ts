import { initMailboxes } from "#agents/mailbox.js";
import { registerSubAgent } from "#agents/registry.js";
import { runSubAgent } from "#agents/sub-agent.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "agent_spawn",
  description:
    "Spawns a sub-agent that works on a task in parallel. It returns immediately with the sub-agent id: " +
    "the sub-agent's replies arrive later as messages, and you can write to it with agent_send.",
  parameters: {
    properties: {
      prompt: { type: "string", description: "Complete instructions for the sub-agent: it does not see this conversation" },
    },
    required: ["prompt"],
  },
  exec: async ({ prompt }, rl) => {
    const info = registerSubAgent(prompt);
    await initMailboxes(info.id);
    void runSubAgent(info, rl);
    return `Sub-agent ${info.id} avviato`;
  },
});
