import { randomBytes } from "node:crypto";
import { AgentContext, AgentTool } from "#tools/models.js";
import { Effort } from "#config.js";
import type { Message, ToolCall } from "../providers/types.js";
import { Providers, loadProviders, resolveTarget } from "../providers/registry.js";
import { current } from "../conversation.js";
import { publish } from "../hub.js";
import { emit, emitThinking, emitUsage } from "./activity.js";
import { MAIN_AGENT_ID } from "./constants.js";
import { systemPromptFor } from "../rules/context.js";
import { setLastUsage } from "./usage.js";
import { Stall, StepRecord, stallOf } from "./stall.js";
import { isRepeating } from "./loops.js";
import { getEffort, getModel } from "./model.js";
import { safely } from "../analytics/store.js";
import { WORKSPACE } from "#tools/files/paths.js";

export const NO_MODEL = "No model is set up yet: choose one for the medium tier (the setup in the page, or /setup).";
const MAX_STEPS = 25; // Guard against infinite loops (small models sometimes get stuck)
const INTERRUPTED = "INTERRUPTED by the user";
const LOOP_NUDGE =
  "Your reasoning was repeating itself and was cut. Do not reason about it again: use what is above, including any result a sub-agent has delivered, " +
  "and either answer or call the next tool.";
const STALLED: Record<"repeat" | "waiting", string> = {
  repeat: "NOT RUN: the same step was repeated several times, so the turn was stopped",
  waiting: "NOT RUN: waiting by polling is not needed. The turn ended; it starts again by itself when a sub-agent writes",
};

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
  providers?: Providers; // where models come from: the configured ones unless a test gives its own
};

export async function runSteps(options: RunStepsOptions): Promise<{ finalText: string; hitLimit: boolean; stalled?: Stall }> {
  const { messages, beforeStep, signal } = options;
  const { agentId } = options.context;
  const context: AgentContext = { agentId, signal };
  const isMain = agentId === MAIN_AGENT_ID;
  const wanted = options.model ?? getModel();
  if (!wanted) throw new Error(NO_MODEL);
  const target = resolveTarget(wanted, options.providers ?? loadProviders());
  const model = target.ref;
  const effort = isMain ? getEffort() : options.effort;
  const conversation = current();
  conversation.autoAnswer.delete(agentId); // it applied to the previous turn
  let steps = 0;
  let finalText = "";
  const recent: StepRecord[] = []; // the steps of this turn
  let nudged = false; // a reasoning loop is cut once; a second one ends the turn

  while (steps < MAX_STEPS && !signal.aborted) {
    steps++;
    const tools = typeof options.tools === "function" ? options.tools() : options.tools;
    if (options.systemPrompt !== undefined && messages[0]?.role === "system") {
      const prompt = systemPromptFor(options.systemPrompt);
      if (messages[0].content !== prompt) messages[0].content = prompt; // in place: no second system message
    }
    await beforeStep?.();

    const reply: { content: string; thinking?: string; thinkingSignature?: string; toolCalls: ToolCall[] } = { content: "", toolCalls: [] };
    let inputTokens = 0;
    let outputTokens = 0;
    const generation = new AbortController(); // cuts this one reply, not the turn
    let looped = false;
    let checkedAt = 0;
    let contentCheckedAt = 0;
    emitThinking(agentId, true);
    try {
      const stream = target.provider.chat({
        model: target.model,
        messages,
        tools: Object.values(tools).map(({ type, function: definition }) => ({ type, function: definition })),
        effort,
        signal: AbortSignal.any([signal, generation.signal]),
      });
      for await (const chunk of stream) {
        if (chunk.type === "thinking") {
          reply.thinking = (reply.thinking ?? "") + chunk.text;
          publish({ type: "delta", conversation, agent: agentId, text: chunk.text, reasoning: true });
          if (reply.thinking.length - checkedAt >= 400 && ((checkedAt = reply.thinking.length), isRepeating(reply.thinking))) {
            looped = true;
            generation.abort();
            break;
          }
        } else if (chunk.type === "thinking_signature") reply.thinkingSignature = chunk.signature;
        else if (chunk.type === "tool_call") reply.toolCalls.push(chunk.call);
        else if (chunk.type === "text") {
          reply.content += chunk.text;
          conversation.partials.set(agentId, reply.content);
          publish({ type: "delta", conversation, agent: agentId, text: chunk.text });
          // some models reason in the reply itself, and loop there just the same
          if (reply.content.length - contentCheckedAt >= 400 && ((contentCheckedAt = reply.content.length), isRepeating(reply.content))) {
            looped = true;
            generation.abort();
            break;
          }
        } else {
          inputTokens = chunk.input;
          outputTokens = chunk.output;
        }
      }
    } catch (err) {
      if (!signal.aborted && !looped) throw err;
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

    if (looped) {
      if (nudged) return { finalText, hitLimit: false, stalled: "loop" };
      nudged = true;
      messages.push({ role: "user", content: LOOP_NUDGE }); // the looping reply itself stays out of the history
      continue;
    }

    emitUsage(agentId, inputTokens, outputTokens);
    safely((a) =>
      a.recordCall({ session: conversation.sessionId, workspace: WORKSPACE, agent: agentId, model, input: inputTokens, output: outputTokens }),
    );
    if (isMain) setLastUsage(inputTokens, outputTokens);

    // Always add the assistant's reply to the history
    messages.push({
      role: "assistant",
      content: reply.content,
      ...(reply.thinking ? { thinking: reply.thinking } : {}),
      ...(reply.thinkingSignature ? { thinkingSignature: reply.thinkingSignature } : {}),
      ...(reply.toolCalls.length ? { toolCalls: reply.toolCalls } : {}),
    });

    if (reply.content) emit(agentId, "assistant", reply.content);

    if (!reply.toolCalls.length) {
      finalText = reply.content;
      return { finalText, hitLimit: false }; // No tool requested: turn complete
    }

    recent.push({ text: reply.content, calls: reply.toolCalls });
    const stalled = stallOf(recent, isMain);
    if (stalled === "repeat" || stalled === "waiting") {
      for (const call of reply.toolCalls) messages.push({ role: "tool", content: STALLED[stalled], toolCallId: call.id, name: call.name });
      return { finalText, hitLimit: false, stalled };
    }

    for (const call of reply.toolCalls) {
      // Every tool call gets a result anyway, otherwise the history stays inconsistent for the next turn.
      if (signal.aborted) {
        messages.push({ role: "tool", content: INTERRUPTED, toolCallId: call.id, name: call.name });
        continue;
      }
      const { name, arguments: args } = call;
      const callId = randomBytes(4).toString("hex");
      emit(agentId, "tool", name, undefined, undefined, { call: callId, args });

      const recordTool = (ok: boolean) =>
        safely((a) => a.recordTool({ session: conversation.sessionId, workspace: WORKSPACE, agent: agentId, tool: name, ok }));
      try {
        const result = await runTool(tools, name, args, context);
        recordTool(true);
        emit(agentId, "tool_result", result, undefined, undefined, { call: callId });
        messages.push({ role: "tool", content: result, toolCallId: call.id, name });
      } catch (err: any) {
        recordTool(false);
        // Return the error as the tool result so the model can correct itself
        const content = signal.aborted ? INTERRUPTED : `ERROR running ${name}: ${err.stderr || err.message}`;
        emit(agentId, "tool_result", content, undefined, undefined, { call: callId, error: true });
        messages.push({ role: "tool", content, toolCallId: call.id, name });
      }
    }
  }

  return { finalText, hitLimit: !signal.aborted };
}
