import { Message } from "ollama";
import * as readline from "node:readline/promises";
import { runSteps } from "./run-steps.js";
import tools from "#tools/index.js";
import { AgentTool } from "#tools/models.js";
import { MAIN_AGENT_ID, POLL_INTERVAL_MS } from "./constants.js";
import { createReader, sendMessage, toConversationMessage } from "./mailbox.js";
import { SubAgentInfo, setStatus } from "./registry.js";

const IDLE_TIMEOUT_MS = 60_000;
const MAX_TURNS = 10;
const EXCLUDED_TOOLS = ["agent_spawn", "agent_list", "agent_kill"];

const SYSTEM_PROMPT =
  "Sei un sub-agent creato da un agent principale (\"main\") per svolgere un compito. " +
  "Usa i tool a tua disposizione quando necessario. " +
  "La tua risposta finale viene inviata automaticamente a main: usa agent_send (to: \"main\") solo per fare " +
  "una domanda o dare un aggiornamento mentre stai ancora lavorando. " +
  "Lavori in background: l'utente parla solo con main, quindi scrivi risposte brevi e utili a main. " +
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
  const { signal } = info.controller;

  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      if (signal.aborted) return;
      setStatus(info, "running");
      const { finalText } = await runSteps({
        context: { agentId: info.id },
        messages,
        tools: subAgentTools(),
        rl,
        signal,
        model: info.model,
        beforeStep: async () => {
          for (const message of await readInbox()) messages.push(toConversationMessage(message));
        },
      });

      if (signal.aborted) return;
      if (finalText) {
        await sendMessage(info.id, "to-main", info.id, MAIN_AGENT_ID, finalText);
      }

      if (signal.aborted) return;
      setStatus(info, "idle");
      const incoming = await waitForMessages(readInbox, signal);
      if (signal.aborted) return;
      if (!incoming.length) break;
      for (const message of incoming) messages.push(toConversationMessage(message));
    }
    setStatus(info, "finished");
  } catch (err: any) {
    if (signal.aborted) return;
    setStatus(info, "error");
    await sendMessage(info.id, "to-main", info.id, MAIN_AGENT_ID, `ERRORE: ${err.message}`);
  }
}
