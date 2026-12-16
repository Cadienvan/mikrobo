import { MAIN_AGENT_ID } from "#agents/constants.js";
import { sendMessage } from "#agents/mailbox.js";
import { getSubAgent, isActive } from "#agents/registry.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "agent_send",
  description: "Sends a message to another agent. The main agent writes to a sub-agent id, a sub-agent writes to \"main\"",
  parameters: {
    properties: {
      to: { type: "string", description: "Recipient agent id (a sub-agent can only write to \"main\")" },
      content: { type: "string", description: "Text of the message" },
    },
    required: ["to", "content"],
  },
  exec: async ({ to, content }, _rl, { agentId }) => {
    if (agentId === MAIN_AGENT_ID) {
      const target = getSubAgent(to);
      if (!target) throw new Error(`L'agente "${to}" non esiste`);
      if (!isActive(target)) {
        throw new Error(`L'agente "${to}" ha terminato (${target.status}) e non legge più messaggi`);
      }
      await sendMessage(to, "to-sub", MAIN_AGENT_ID, to, content);
    } else {
      if (to !== MAIN_AGENT_ID) throw new Error(`Un sub-agent può scrivere solo a "${MAIN_AGENT_ID}"`);
      await sendMessage(agentId, "to-main", agentId, MAIN_AGENT_ID, content);
    }
    return `Messaggio inviato a ${to}`;
  },
});
