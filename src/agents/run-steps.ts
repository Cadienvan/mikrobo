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
import { safely } from "../analytics/store.js";
import { WORKSPACE } from "#tools/files/paths.js";

const MAX_STEPS = 25; // Guard against infinite loops (small models sometimes get stuck)
const INTERRUPTED = "INTERRUPTED by the user";

async function runTool(
  tools: Record<string, AgentTool>,
  name: string,
  args: Record<string, any>,
  context: AgentContext
): Promise<string> {
  if (tools.hasOwnProperty(name)) {
    return await tools[name].exec(args, context);
  }

  throw new Error(`Unknown tool: ${name}`);
}

export type RunStepsOptions = {
  context: { agentId: string };
  messages: Message[];
  tools: Record<string, AgentTool> | (() => Record<string, AgentTool>); // a function is re-evaluated at every step: MCP tools are turned on and off mid-work
  beforeStep?: () => Promise<void>;
  signal: AbortSignal;
  model?: string;
  effort?: Effort;
  systemPrompt?: string; // base prompt: at every step it becomes messages[0] together with the rules in force
};

// Not every model supports `think`: in that case the call is repeated without it.
const rejectsThink = (err: any) => /think/i.test(String(err?.message));

// The client can only cancel a stream that has started: passing the signal to fetch also stops the wait for the first token.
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
  conversation.autoAnswer.delete(agentId); // it applied to the previous turn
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
        num_ctx: NUM_CTX, // Essential so that files read are not truncated!
        temperature: 0.1, // Low temperature = much more precise tool calls
      },
    });

  while (steps < MAX_STEPS && !signal.aborted) {
    steps++;
    const tools = typeof options.tools === "function" ? options.tools() : options.tools;
    if (options.systemPrompt !== undefined && messages[0]?.role === "system") {
      const prompt = systemPromptFor(options.systemPrompt);
      if (messages[0].content !== prompt) messages[0].content = prompt; // in place: no second system message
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
        if (message?.thinking) {
          reply.thinking = (reply.thinking ?? "") + message.thinking;
          publish({ type: "delta", conversation, agent: agentId, text: message.thinking, reasoning: true });
        }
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
      if (reply.thinking) emit(agentId, "reasoning", reply.thinking);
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
    safely((a) =>
      a.recordCall({ session: conversation.sessionId, workspace: WORKSPACE, agent: agentId, model, input: inputTokens, output: outputTokens }),
    );
    if (isMain) setLastUsage(inputTokens, outputTokens);

    // Always add the assistant's reply to the history
    messages.push(reply);

    if (reply.content) emit(agentId, "assistant", reply.content);

    if (!reply.tool_calls?.length) {
      finalText = reply.content;
      return { finalText, hitLimit: false }; // No tool requested: turn complete
    }

    for (const call of reply.tool_calls) {
      // Every tool call gets a result anyway, otherwise the history stays inconsistent for the next turn.
      if (signal.aborted) {
        messages.push({ role: "tool", content: INTERRUPTED });
        continue;
      }
      const { name, arguments: args } = call.function;
      const callId = randomBytes(4).toString("hex");
      emit(agentId, "tool", name, undefined, undefined, { call: callId, args });

      const recordTool = (ok: boolean) =>
        safely((a) => a.recordTool({ session: conversation.sessionId, workspace: WORKSPACE, agent: agentId, tool: name, ok }));
      try {
        const result = await runTool(tools, name, args, context);
        recordTool(true);
        emit(agentId, "tool_result", result, undefined, undefined, { call: callId });
        messages.push({ role: "tool", content: result });
      } catch (err: any) {
        recordTool(false);
        // Return the error as the tool result so the model can correct itself
        const content = signal.aborted ? INTERRUPTED : `ERROR running ${name}: ${err.stderr || err.message}`;
        emit(agentId, "tool_result", content, undefined, undefined, { call: callId, error: true });
        messages.push({ role: "tool", content });
      }
    }
  }

  return { finalText, hitLimit: !signal.aborted };
}
