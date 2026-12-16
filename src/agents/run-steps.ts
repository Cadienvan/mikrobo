import ollama, { Message } from "ollama";
import * as readline from "node:readline/promises";
import { AgentContext, AgentTool } from "#tools/models.js";
import { emit, emitThinking, emitUsage } from "./activity.js";
import { MAIN_AGENT_ID, NUM_CTX } from "./constants.js";
import { setLastUsage } from "./usage.js";
import { startThinking, stopThinking } from "./thinking.js";
import { getModel } from "./model.js";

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
  model?: string;
};

export async function runSteps(options: RunStepsOptions): Promise<{ finalText: string; hitLimit: boolean }> {
  const { context, messages, tools, rl, beforeStep, signal, model } = options;
  let steps = 0;
  let finalText = "";

  while (steps < MAX_STEPS && !signal?.aborted) {
    steps++;
    await beforeStep?.();

    const isMain = context.agentId === MAIN_AGENT_ID;
    emitThinking(context.agentId, true);
    if (isMain) startThinking();
    let response;
    try {
      response = await ollama.chat({
        model: model ?? getModel(),
        messages,
        tools: Object.values(tools),
        options: {
          num_ctx: NUM_CTX, // Fondamentale per non troncare i file letti!
          temperature: 0.1, // Bassa temperatura = tool call molto più precise
        },
      });
    } finally {
      if (isMain) stopThinking();
      emitThinking(context.agentId, false);
    }
    const inputTokens = response.prompt_eval_count ?? 0;
    const outputTokens = response.eval_count ?? 0;
    emitUsage(context.agentId, inputTokens, outputTokens);
    if (isMain) setLastUsage(inputTokens, outputTokens);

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
