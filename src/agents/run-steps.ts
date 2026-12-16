import { Message, Ollama } from "ollama";
import { randomBytes } from "node:crypto";
import { AgentContext, AgentTool } from "#tools/models.js";
import { Effort, toThink } from "#config.js";
import { current } from "../conversation.js";
import { publish } from "../hub.js";
import { emit, emitThinking, emitUsage } from "./activity.js";
import { MAIN_AGENT_ID, NUM_CTX } from "./constants.js";
import { systemPromptFor } from "../rules/context.js";
import { setLastUsage } from "./usage.js";
import { getEffort, getModel } from "./model.js";

const MAX_STEPS = 25; // Guardia anti-loop infinito (i modelli piccoli a volte si incantano)
const INTERRUPTED = "INTERROTTO dall'utente";

async function runTool(
  tools: Record<string, AgentTool>,
  name: string,
  args: Record<string, any>,
  context: AgentContext
): Promise<string> {
  if (tools.hasOwnProperty(name)) {
    return await tools[name].exec(args, context);
  }

  throw new Error(`Tool sconosciuto: ${name}`);
}

export type RunStepsOptions = {
  context: { agentId: string };
  messages: Message[];
  tools: Record<string, AgentTool> | (() => Record<string, AgentTool>); // una funzione si rivaluta a ogni passo: i tool MCP si attivano e disattivano a metà lavoro
  beforeStep?: () => Promise<void>;
  signal: AbortSignal;
  model?: string;
  effort?: Effort;
  systemPrompt?: string; // prompt di base: a ogni passo diventa messages[0] insieme alle regole in vigore
};

// Non tutti i modelli supportano `think`: in quel caso si ripete la chiamata senza.
const rejectsThink = (err: any) => /think/i.test(String(err?.message));

// Il client sa annullare solo uno stream già iniziato: passando il segnale a fetch si ferma anche l'attesa del primo token.
const abortableClient = (signal: AbortSignal): Ollama =>
  new Ollama({
    fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal }),
  });

export async function runSteps(options: RunStepsOptions): Promise<{ finalText: string; hitLimit: boolean }> {
  const { messages, beforeStep, signal } = options;
  const { agentId } = options.context;
  const context: AgentContext = { agentId, signal };
  const isMain = agentId === MAIN_AGENT_ID;
  const model = options.model ?? getModel();
  const think = toThink(isMain ? getEffort() : options.effort);
  const client = abortableClient(signal);
  const conversation = current();
  conversation.autoAnswer.delete(agentId); // valeva per il turno precedente
  let steps = 0;
  let finalText = "";

  const chat = (withThink: typeof think, tools: Record<string, AgentTool>) =>
    client.chat({
      model,
      messages,
      stream: true,
      tools: Object.values(tools),
      ...(withThink !== undefined ? { think: withThink } : {}),
      options: {
        num_ctx: NUM_CTX, // Fondamentale per non troncare i file letti!
        temperature: 0.1, // Bassa temperatura = tool call molto più precise
      },
    });

  while (steps < MAX_STEPS && !signal.aborted) {
    steps++;
    const tools = typeof options.tools === "function" ? options.tools() : options.tools;
    if (options.systemPrompt !== undefined && messages[0]?.role === "system") {
      const prompt = systemPromptFor(options.systemPrompt);
      if (messages[0].content !== prompt) messages[0].content = prompt; // sul posto: nessun secondo messaggio di sistema
    }
    await beforeStep?.();

    const reply: Message = { role: "assistant", content: "" };
    let inputTokens = 0;
    let outputTokens = 0;
    emitThinking(agentId, true);
    try {
      const stream = await chat(think, tools).catch((err) => {
        if (think === undefined || signal.aborted || !rejectsThink(err)) throw err;
        return chat(undefined, tools);
      });
      for await (const { message, prompt_eval_count, eval_count } of stream) {
        if (message?.thinking) reply.thinking = (reply.thinking ?? "") + message.thinking;
        if (message?.tool_calls?.length) reply.tool_calls = [...(reply.tool_calls ?? []), ...message.tool_calls];
        if (message?.content) {
          reply.content += message.content;
          conversation.partials.set(agentId, reply.content);
          publish({ type: "delta", conversation, agent: agentId, text: message.content });
        }
        inputTokens = prompt_eval_count ?? inputTokens;
        outputTokens = eval_count ?? outputTokens;
      }
    } catch (err) {
      if (!signal.aborted) throw err;
    } finally {
      conversation.partials.delete(agentId);
      emitThinking(agentId, false);
    }

    if (signal.aborted) {
      if (isMain && reply.content) {
        messages.push({ role: "assistant", content: reply.content });
        emit(agentId, "assistant", reply.content);
      }
      break;
    }

    emitUsage(agentId, inputTokens, outputTokens);
    if (isMain) setLastUsage(inputTokens, outputTokens);

    // Aggiungiamo sempre la risposta dell'assistente alla cronologia
    messages.push(reply);

    if (reply.content) emit(agentId, "assistant", reply.content);

    if (!reply.tool_calls?.length) {
      finalText = reply.content;
      return { finalText, hitLimit: false }; // Nessun tool richiesto: turno completato
    }

    for (const call of reply.tool_calls) {
      // Ogni tool call ha comunque un risultato, altrimenti la cronologia resta incoerente per il turno dopo.
      if (signal.aborted) {
        messages.push({ role: "tool", content: INTERRUPTED });
        continue;
      }
      const { name, arguments: args } = call.function;
      const callId = randomBytes(4).toString("hex");
      emit(agentId, "tool", name, undefined, undefined, { call: callId, args });

      try {
        const result = await runTool(tools, name, args, context);
        emit(agentId, "tool_result", result, undefined, undefined, { call: callId });
        messages.push({ role: "tool", content: result });
      } catch (err: any) {
        // Restituiamo l'errore come risultato del tool così il modello può correggersi
        const content = signal.aborted ? INTERRUPTED : `ERRORE nell'esecuzione di ${name}: ${err.stderr || err.message}`;
        emit(agentId, "tool_result", content, undefined, undefined, { call: callId, error: true });
        messages.push({ role: "tool", content });
      }
    }
  }

  return { finalText, hitLimit: !signal.aborted };
}
