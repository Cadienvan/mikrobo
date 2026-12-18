import { HttpError, isLocalUrl, requestDroppingRejected, requestJson, resolveKey, trimSlash } from "./http.js";
import { readSse } from "./stream.js";
import type { ChatChunk, ChatRequest, ListedModel, Message, Provider, ProviderConfig } from "./types.js";

export const ANTHROPIC_URL = "https://api.anthropic.com";
const API_VERSION = "2023-06-01";
const MAX_TOKENS = 32000; // the API requires a limit; it also bounds what thinking may spend

// Thinking tokens for models that take a budget instead of an effort level (older ones).
const BUDGETS = { low: 2048, medium: 8192, high: 16384 } as const;

type Block = Record<string, unknown>;
type Wire = { role: "user" | "assistant"; content: Block[] };

// The API takes the system prompt apart from the messages, and wants every tool result in the user turn that follows the call.
export function toWire(messages: Message[], withThinking: boolean): { system: string; messages: Wire[] } {
  const system: string[] = [];
  const out: Wire[] = [];
  const add = (role: Wire["role"], blocks: Block[]) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last?.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of messages) {
    if (m.role === "system") system.push(m.content);
    else if (m.role === "user") add("user", m.content ? [{ type: "text", text: m.content }] : []);
    else if (m.role === "tool") add("user", [{ type: "tool_result", tool_use_id: m.toolCallId, content: m.content || "(no output)" }]);
    else {
      add("assistant", [
        // A thinking block is only valid with the signature the API gave it.
        ...(withThinking && m.thinkingSignature ? [{ type: "thinking", thinking: m.thinking ?? "", signature: m.thinkingSignature }] : []),
        ...(m.content ? [{ type: "text", text: m.content }] : []),
        ...(m.toolCalls ?? []).map((c) => ({ type: "tool_use", id: c.id, name: c.name, input: c.arguments })),
      ]);
    }
  }
  return { system: system.join("\n\n"), messages: out };
}

function parseInput(text: string): Record<string, any> {
  try {
    const parsed = JSON.parse(text || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {}; // the tool then reports what is missing, and the model corrects itself
  }
}

export function anthropicProvider(id: string, config: ProviderConfig): Provider {
  const baseUrl = trimSlash(config.baseUrl ?? ANTHROPIC_URL).replace(/\/v1$/, "");
  const headers = () => {
    const key = resolveKey(id, config.apiKey);
    return { "anthropic-version": API_VERSION, ...(key ? { "x-api-key": key } : {}) };
  };

  async function* chat({ model, messages, tools, effort, signal }: ChatRequest): AsyncGenerator<ChatChunk> {
    // Current models take an effort level, older ones a thinking budget, some none: each is tried in turn, until the
    // server accepts one. With `off` nothing is sent and the model thinks, or not, as it does by default.
    const level = effort && effort !== "off" ? effort : undefined;
    const variants: ("adaptive" | "budget" | "none")[] = level ? ["adaptive", "budget", "none"] : ["none"];
    let response: Response | undefined;
    for (const [index, variant] of variants.entries()) {
      const wire = toWire(messages, variant !== "none");
      const thinking = variant === "adaptive" ? { thinking: { type: "adaptive", display: "summarized" }, output_config: { effort: level } } : variant === "budget" ? { thinking: { type: "enabled", budget_tokens: BUDGETS[level!] } } : {};
      try {
        response = await requestDroppingRejected(
          id,
          `${baseUrl}/v1/messages`,
          {
            headers: headers(),
            signal,
            body: {
              model,
              max_tokens: MAX_TOKENS,
              stream: true,
              messages: wire.messages,
              ...(wire.system ? { system: wire.system } : {}),
              ...(tools.length ? { tools: tools.map((t) => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters })) } : {}),
              ...thinking,
              ...(variant === "none" ? { temperature: 0.1 } : {}), // thinking models do not take one
            },
          },
          ["output_config", "temperature"],
        );
        break;
      } catch (err) {
        const last = index === variants.length - 1;
        if (last || !(err instanceof HttpError) || ![400, 422].includes(err.status) || !/thinking|effort/i.test(err.message) || signal.aborted) throw err;
      }
    }

    let input = 0;
    let output = 0;
    const open = new Map<number, { type: string; id?: string; name?: string; json: string }>();
    for await (const event of readSse(response!.body!)) {
      const part = JSON.parse(event.data);
      switch (part.type) {
        case "error":
          throw new Error(`${id}: ${part.error?.message ?? JSON.stringify(part.error)}`);
        case "message_start": {
          const u = part.message?.usage ?? {};
          // The whole prompt counts, cached or not: it is what fills the context window.
          input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
          output = u.output_tokens ?? 0;
          break;
        }
        case "content_block_start":
          open.set(part.index, { type: part.content_block?.type, id: part.content_block?.id, name: part.content_block?.name, json: "" });
          break;
        case "content_block_delta": {
          const delta = part.delta ?? {};
          if (delta.type === "text_delta" && delta.text) yield { type: "text", text: delta.text };
          else if (delta.type === "thinking_delta" && delta.thinking) yield { type: "thinking", text: delta.thinking };
          else if (delta.type === "signature_delta" && delta.signature) yield { type: "thinking_signature", signature: delta.signature };
          else if (delta.type === "input_json_delta") {
            const block = open.get(part.index);
            if (block) block.json += delta.partial_json ?? "";
          }
          break;
        }
        case "content_block_stop": {
          const block = open.get(part.index);
          open.delete(part.index);
          if (block?.type === "tool_use") yield { type: "tool_call", call: { id: block.id!, name: block.name!, arguments: parseInput(block.json) } };
          break;
        }
        case "message_delta":
          output = part.usage?.output_tokens ?? output;
          if (part.delta?.stop_reason === "refusal") throw new Error(`${id}: the model declined to answer this request`);
          break;
      }
    }
    yield { type: "usage", input, output };
  }

  async function listModels(signal?: AbortSignal): Promise<ListedModel[]> {
    if (config.models?.length) return config.models.map((name) => ({ name })); // what the user wrote is taken as it is
    try {
      const names: ListedModel[] = [];
      let after: string | undefined;
      for (;;) {
        const page = await requestJson(id, `${baseUrl}/v1/models?limit=1000${after ? `&after_id=${encodeURIComponent(after)}` : ""}`, { headers: headers(), signal });
        for (const m of page.data ?? []) names.push({ name: m.id });
        if (!page.has_more || !page.last_id) return names;
        after = page.last_id;
      }
    } catch (err) {
      if (err instanceof HttpError && [404, 405, 501].includes(err.status)) return []; // the server does not list its models: it still answers
      throw err;
    }
  }

  return { id, type: "anthropic", baseUrl, remote: !isLocalUrl(baseUrl), authoritativeCatalog: false, chat, listModels };
}
