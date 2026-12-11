import { Message } from "ollama";
import * as readline from "node:readline/promises";
import { runSteps } from "./run-steps.js";
import tools from "#tools/index.js";
import { AgentTool } from "#tools/models.js";
import { MAIN_AGENT_ID, POLL_INTERVAL_MS, createReader, sendMessage, toConversationMessage } from "./mailbox.js";
import { SubAgentInfo } from "./registry.js";

const IDLE_TIMEOUT_MS = 60_000;
const MAX_TURNS = 10;
const EXCLUDED_TOOLS = ["agent_spawn", "agent_list", "agent_kill"];

const SYSTEM_PROMPT =
  "Sei un sub-agent creato da un agent principale (\"main\") per svolgere un compito. " +
  "Usa i tool a tua disposizione quando necessario. " +
  "Non conosci la data odierna: per qualsiasi domanda su date usa sempre il tool date. " +
  "La tua risposta finale viene inviata automaticamente a main: usa agent_send (to: \"main\") solo per fare " +
  "una domanda o dare un aggiornamento mentre stai ancora lavorando. " +
  "Se un messaggio di main non richiede azioni, rispondi in una riga.";

function subAgentTools(): Record<string, AgentTool> {
  return Object.fromEntries(Object.entries(tools).filter(([name]) => !EXCLUDED_TOOLS.includes(name)));
}

async function waitForMessages(read: ReturnType<typeof createReader>, signal: AbortSignal) {
  const deadline = Date.now() + IDLE_TIMEOUT_MS;
  while (Date.now() < deadline && !signal.aborted) {
    const messages = await read();
    if (messages.length) return messages;
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  return [];
}

export async function runSubAgent(info: SubAgentInfo, rl: readline.Interface): Promise<void> {
  const readInbox = createReader(info.id, "to-sub");
  const messages: Message[] = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: info.prompt },
  ];
  const label = `[${info.id}]`;
  const { signal } = info.controller;

  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      if (signal.aborted) return;
      info.status = "running";
      const { finalText } = await runSteps({
        context: { agentId: info.id },
        messages,
        tools: subAgentTools(),
        rl,
        label,
        signal,
        beforeStep: async () => {
          for (const message of await readInbox()) messages.push(toConversationMessage(message));
        },
      });

      if (signal.aborted) return;
      if (finalText) {
        await sendMessage(info.id, "to-main", info.id, MAIN_AGENT_ID, finalText);
      }

      if (signal.aborted) return;
      info.status = "idle";
      const incoming = await waitForMessages(readInbox, signal);
      if (signal.aborted) return;
      if (!incoming.length) break;
      for (const message of incoming) messages.push(toConversationMessage(message));
    }
    info.status = "finished";
  } catch (err: any) {
    if (signal.aborted) return;
    info.status = "error";
    await sendMessage(info.id, "to-main", info.id, MAIN_AGENT_ID, `ERRORE: ${err.message}`);
  }
}
