import ollama, { Message } from "ollama";
import * as readline from "node:readline/promises";
import { AgentContext, AgentTool } from "#tools/models.js";
import { emit } from "./activity.js";

export const MODEL = process.env.OLLAMA_MODEL || "gemma4:e2b-mlx"; // Cambia in base alla tua RAM
const MAX_STEPS = 25; // Guardia anti-loop infinito (i modelli piccoli a volte si incantano)

async function runTool(
  tools: Record<string, AgentTool>,
  name: string,
  args: Record<string, any>,
  rl: readline.Interface,
  context: AgentContext
): Promise<string> {
  if (tools.hasOwnProperty(name)) {
    return await tools[name].exec(args, rl, context);
  }

  throw new Error(`Tool sconosciuto: ${name}`);
}

export type RunStepsOptions = {
  context: AgentContext;
  messages: Message[];
  tools: Record<string, AgentTool>;
  rl: readline.Interface;
  beforeStep?: () => Promise<void>;
  signal?: AbortSignal;
};

export async function runSteps(options: RunStepsOptions): Promise<{ finalText: string; hitLimit: boolean }> {
  const { context, messages, tools, rl, beforeStep, signal } = options;
  let steps = 0;
  let finalText = "";

  while (steps < MAX_STEPS && !signal?.aborted) {
    steps++;
    await beforeStep?.();

    const response = await ollama.chat({
      model: MODEL,
      messages,
      tools: Object.values(tools),
      options: {
        num_ctx: 32768, // Fondamentale per non troncare i file letti!
        temperature: 0.1, // Bassa temperatura = tool call molto più precise
      },
    });

    if (signal?.aborted) break;

    // Aggiungiamo sempre la risposta dell'assistente alla cronologia
    messages.push(response.message);

    if (response.message.content) {
      emit(context.agentId, "assistant", response.message.content);
    }

    const toolCalls = response.message.tool_calls;
    if (!toolCalls || toolCalls.length === 0) {
      finalText = response.message.content;
      return { finalText, hitLimit: false }; // Nessun tool richiesto: turno completato
    }

    for (const call of toolCalls) {
      if (signal?.aborted) break;
      const { name, arguments: args } = call.function;
      emit(context.agentId, "tool", `${name}(${JSON.stringify(args)})`);

      try {
        const result = await runTool(tools, name, args, rl, context);
        messages.push({ role: "tool", content: result });
      } catch (err: any) {
        // Restituiamo l'errore come risultato del tool così il modello può correggersi
        messages.push({
          role: "tool",
          content: `ERRORE nell'esecuzione di ${name}: ${err.stderr || err.message}`,
        });
      }
    }
  }

  return { finalText, hitLimit: !signal?.aborted };
}
