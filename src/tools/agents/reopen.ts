import { MAIN_AGENT_ID } from "#agents/constants.js";
import { sendMessage } from "#agents/mailbox.js";
import { getSubAgent, isActive, setStatus } from "#agents/registry.js";
import { runSubAgent } from "#agents/sub-agent.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "agent_reopen",
  description:
    "Reopens a sub-agent that already delivered its result or failed, giving it NEW work. It keeps its previous context. " +
    "Use it only when a new result is needed that builds on that context; never to thank, confirm or acknowledge.",
  parameters: {
    properties: {
      id: { type: "string", description: "Id of the closed sub-agent (see agent_list)" },
      task: { type: "string", description: "The new work to do and the result expected" },
    },
    required: ["id", "task"],
  },
  exec: async ({ id, task }, { signal }) => {
    const target = getSubAgent(id);
    if (!target) throw new Error(`L'agente "${id}" non esiste`);
    if (isActive(target)) throw new Error(`L'agente "${id}" sta ancora lavorando: per scrivergli usa agent_send`);
    if (target.status === "killed") throw new Error(`L'agente "${id}" è stato fermato e non si può riaprire: se serve, creane uno nuovo`);
    if (!task?.trim()) throw new Error("Indica il nuovo lavoro in task");

    target.controller = new AbortController();
    setStatus(target, "running");
    await sendMessage(id, "to-sub", MAIN_AGENT_ID, id, task, "reopen");
    if (signal.aborted) target.controller.abort();
    void runSubAgent(target);
    return `Agente ${id} riaperto: il nuovo risultato arriverà come messaggio`;
  },
});
