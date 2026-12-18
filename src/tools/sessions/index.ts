import { MAIN_AGENT_ID } from "../../agents/constants.js";
import { deliver, exchangeBetween, isScheduled, refusal } from "../../agents/peers.js";
import { isActive } from "../../agents/registry.js";
import { conversations, current } from "../../conversation.js";
import { AgentTool, defineTool } from "../models.js";

const sessionList = defineTool({
  name: "session_list",
  description:
    "Lists the other open sessions (tabs) in this folder, each with its own main agent: whether it is working, " +
    "whether it takes messages, and how many messages you have exchanged with it since the user last wrote",
  parameters: { properties: {} },
  exec: async () => {
    const self = current();
    const others = [...conversations.values()]
      .filter((c) => c !== self)
      .map((c) => {
        const { sent, ended } = exchangeBetween(self.tabId, c.tabId);
        return {
          id: c.tabId,
          title: c.title || null,
          working: c.busy,
          activeAgents: [...c.agents.values()].filter(isActive).length,
          acceptsMessages: !isScheduled(c),
          ...(isScheduled(c) ? { why: "running a schedule" } : {}),
          exchange: { sent, ended },
        };
      });
    if (!others.length) return `No other open session. This one is ${self.tabId}.`;
    return `This session is ${self.tabId}.\n${JSON.stringify(others, null, 2)}`;
  },
});

const sessionSend = defineTool({
  name: "session_send",
  description:
    "Sends a message to the main agent of another open session (see session_list). It does not wait: a reply, if any, arrives as a new message. " +
    "Set end true on the message that closes the exchange (the other side must not reply). " +
    "An exchange has a cap on messages and, once closed, only the user can open it again.",
  parameters: {
    properties: {
      to: { type: "string", description: "Id of the recipient session" },
      content: { type: "string", description: "Text of the message: self-contained, the other session does not see this conversation" },
      end: { type: "boolean", description: "true if this is the last message of the exchange" },
    },
    required: ["to", "content"],
  },
  exec: async ({ to, content, end }, { agentId }) => {
    if (agentId !== MAIN_AGENT_ID) throw new Error("Only the main agent writes to other sessions");
    if (!content.trim()) throw new Error("Put the message in content");
    const self = current();
    const target = conversations.get(to);
    const refused = refusal(self, target, to);
    if (refused) throw new Error(refused);
    deliver(self, target!, content, end === true);
    return end ? `Last message sent to session ${to}: exchange closed` : `Message sent to session ${to}`;
  },
});

export default { session_list: sessionList, session_send: sessionSend } as Record<string, AgentTool>;
