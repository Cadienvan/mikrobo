import { AGENT_TOOLS_FOR_MAIN } from "#tools/agents/main-only.js";
import tools from "#tools/index.js";
import { AgentTool } from "#tools/models.js";
import { mcpTools } from "../mcp/default.js";
import { MAIN_AGENT_ID } from "./constants.js";
import { MessageType, sendMessage, toConversationMessage } from "./mailbox.js";
import { AgentStatus, SubAgentInfo, setStatus } from "./registry.js";
import { runSteps } from "./run-steps.js";

const SYSTEM_PROMPT =
  "You are a sub-agent created by a main agent (\"main\") to carry out a task. " +
  "Use the tools available to you when needed. " +
  "Yours is a contract: the reply you give without calling tools is the final delivery, it is sent to main and closes you. " +
  "So deliver only when the work is done, with a complete and short result: no greetings, no \"standing by\". " +
  "If you need an answer from main before delivering, use agent_send (to: \"main\") with wait_reply true; " +
  "without wait_reply it is just an update. " +
  "You work in the background: the user talks only to main. " +
  "bash and run_code run in a sandbox. Only if a command fails with \"Operation not permitted\" because of it and the command is really needed, " +
  "retry it with unsandboxed true and a reason: the user is asked to approve that run. Never start unsandboxed. " +
  "Do what the task says, with the tools it names: if it asks to change something that exists, change it, do not make a new one. " +
  "Make the tool calls the task takes, one after the other, until what it asks for exists: " +
  "never deliver instructions for someone else to do what your tools can do. " +
  "If a decision you lack really changes your work, ask main with agent_send (to: \"main\", wait_reply true): main knows what the user asked. " +
  "Do not ask to confirm what the task already says.";

// Questions go to main, which has the user's words: a sub-agent asking the user directly asked what was already settled.
const NOT_FOR_SUB_AGENTS = [...AGENT_TOOLS_FOR_MAIN, "question"];

function subAgentTools(): Record<string, AgentTool> {
  return Object.fromEntries(Object.entries(tools).filter(([name]) => !NOT_FOR_SUB_AGENTS.includes(name)));
}

// Delivering closes the agent: from here on only agent_reopen, called by main, can put it back to work.
async function close(info: SubAgentInfo, status: AgentStatus, type: MessageType, content: string, error?: string): Promise<void> {
  setStatus(info, status, error);
  await sendMessage(info.id, "to-main", info.id, MAIN_AGENT_ID, content, type);
}

export async function runSubAgent(info: SubAgentInfo): Promise<void> {
  const { messages } = info;
  if (!messages.length) messages.push({ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: info.prompt });
  const { signal } = info.controller;
  const readInbox = async () => (await info.readFromMain()).map(toConversationMessage);

  try {
    while (!signal.aborted) {
      const { finalText, hitLimit, stalled } = await runSteps({
        context: { agentId: info.id },
        messages,
        systemPrompt: SYSTEM_PROMPT,
        tools: () => ({ ...subAgentTools(), ...mcpTools() }),
        signal,
        model: info.model,
        effort: info.effort,
        beforeStep: async () => {
          messages.push(...(await readInbox()));
        },
      });
      if (signal.aborted) return;
      if (hitLimit || stalled) {
        const reason = stalled ? "Repeated itself without delivering a result" : "Step limit reached without delivering a result";
        return await close(info, "error", "error", reason, reason);
      }

      // Instructions from main that arrived during the last generation: the delivery did not take them into account.
      const late = await readInbox();
      if (signal.aborted) return;
      if (!late.length) return await close(info, "finished", "result", finalText || "(no text in the final reply)");
      messages.push(...late);
    }
  } catch (err: any) {
    if (signal.aborted) return;
    await close(info, "error", "error", err.message, err.message);
  }
}
