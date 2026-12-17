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
    if (!target) throw new Error(`Agent "${id}" does not exist`);
    if (isActive(target)) throw new Error(`Agent "${id}" is still working: use agent_send to write to it`);
    if (target.status === "killed") throw new Error(`Agent "${id}" was stopped and cannot be reopened: spawn a new one if needed`);
    if (!task?.trim()) throw new Error("Put the new work in task");

    target.controller = new AbortController();
    setStatus(target, "running");
    await sendMessage(id, "to-sub", MAIN_AGENT_ID, id, task, "reopen");
    if (signal.aborted) target.controller.abort();
    void runSubAgent(target);
    return `Agent ${id} reopened: the new result will arrive as a message`;
  },
});
