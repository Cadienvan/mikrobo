import { setTimeout } from "node:timers/promises";
import { MAIN_AGENT_ID, POLL_INTERVAL_MS } from "#agents/constants.js";
import { sendMessage } from "#agents/mailbox.js";
import { SubAgentInfo, getSubAgent, isActive, setStatus } from "#agents/registry.js";
import { defineTool } from "#tools/models.js";

const REPLY_TIMEOUT_MS = 5 * 60_000;

async function waitForReply(info: SubAgentInfo, signal: AbortSignal): Promise<string> {
  const deadline = Date.now() + REPLY_TIMEOUT_MS;
  setStatus(info, "idle");
  while (Date.now() < deadline) {
    const replies = await info.readFromMain();
    signal.throwIfAborted();
    if (replies.length) {
      setStatus(info, "running");
      return `Risposta di main: ${replies.map((r) => r.content).join("\n")}`;
    }
    await setTimeout(POLL_INTERVAL_MS, undefined, { signal });
  }
  setStatus(info, "running");
  return "Main non ha risposto: decidi tu, prosegui e indica nella consegna cosa hai scelto.";
}

export default defineTool({
  name: "agent_send",
  description:
    "Sends a message to another agent that is still working. The main agent writes to a sub-agent id, a sub-agent writes to \"main\". " +
    "A sub-agent that delivered its result is closed and reads nothing more.",
  parameters: {
    properties: {
      to: { type: "string", description: "Recipient agent id (a sub-agent can only write to \"main\")" },
      content: { type: "string", description: "Text of the message" },
      wait_reply: { type: "boolean", description: "Sub-agents only: true to ask a question and wait for main's reply, returned as the result" },
    },
    required: ["to", "content"],
  },
  exec: async ({ to, content, wait_reply }, { agentId, signal }) => {
    if (agentId === MAIN_AGENT_ID) {
      const target = getSubAgent(to);
      if (!target) throw new Error(`L'agente "${to}" non esiste`);
      if (!isActive(target)) {
        throw new Error(
          `L'agente "${to}" ha chiuso il suo lavoro (${target.status}) e non legge più messaggi. ` +
            "Non serve confermare né salutare; solo per un nuovo lavoro usa agent_reopen."
        );
      }
      await sendMessage(to, "to-sub", MAIN_AGENT_ID, to, content);
      return `Messaggio inviato a ${to}`;
    }

    if (to !== MAIN_AGENT_ID) throw new Error(`Un sub-agent può scrivere solo a "${MAIN_AGENT_ID}"`);
    const self = getSubAgent(agentId);
    if (!wait_reply || !self) {
      await sendMessage(agentId, "to-main", agentId, MAIN_AGENT_ID, content);
      return `Messaggio inviato a ${to}`;
    }
    await sendMessage(agentId, "to-main", agentId, MAIN_AGENT_ID, content, "question");
    return await waitForReply(self, signal);
  },
});
