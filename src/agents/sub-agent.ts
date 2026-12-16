import { AGENT_TOOLS_FOR_MAIN } from "#tools/agents/main-only.js";
import tools from "#tools/index.js";
import { AgentTool } from "#tools/models.js";
import { mcpTools } from "../mcp/default.js";
import { MAIN_AGENT_ID } from "./constants.js";
import { MessageType, sendMessage, toConversationMessage } from "./mailbox.js";
import { AgentStatus, SubAgentInfo, setStatus } from "./registry.js";
import { runSteps } from "./run-steps.js";

const SYSTEM_PROMPT =
  "Sei un sub-agent creato da un agent principale (\"main\") per svolgere un compito. " +
  "Usa i tool a tua disposizione quando necessario. " +
  "Il tuo è un contratto: la risposta che dai senza chiamare tool è la consegna finale, viene inviata a main e ti chiude. " +
  "Consegna quindi solo a lavoro finito, con il risultato completo e breve: niente saluti, niente \"resto in attesa\". " +
  "Se prima di consegnare ti serve una risposta da main, usa agent_send (to: \"main\") con wait_reply true; " +
  "senza wait_reply è solo un aggiornamento. " +
  "Lavori in background: l'utente conversa solo con main. " +
  "Se ti manca una decisione che spetta all'utente e cambia il tuo lavoro, chiedila con question, proponendo la risposta che consigli.";

function subAgentTools(): Record<string, AgentTool> {
  return Object.fromEntries(Object.entries(tools).filter(([name]) => !AGENT_TOOLS_FOR_MAIN.includes(name)));
}

// La consegna chiude l'agente: da qui in poi solo agent_reopen, chiamato da main, può rimetterlo al lavoro.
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
      const { finalText, hitLimit } = await runSteps({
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
      if (hitLimit) {
        const reason = "Limite di passi raggiunto senza consegnare un risultato";
        return await close(info, "error", "error", reason, reason);
      }

      // Istruzioni di main arrivate durante l'ultima generazione: la consegna non ne ha tenuto conto.
      const late = await readInbox();
      if (signal.aborted) return;
      if (!late.length) return await close(info, "finished", "result", finalText || "(nessun testo nella risposta finale)");
      messages.push(...late);
    }
  } catch (err: any) {
    if (signal.aborted) return;
    await close(info, "error", "error", err.message, err.message);
  }
}
