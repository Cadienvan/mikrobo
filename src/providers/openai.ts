import { randomBytes } from "node:crypto";
import { HttpError, bearer, isLocalUrl, requestDroppingRejected, requestJson, trimSlash } from "./http.js";
import { readSse } from "./stream.js";
import type { ChatChunk, ChatRequest, ListedModel, Message, Provider, ProviderConfig } from "./types.js";

export const OPENAI_URL = "https://api.openai.com/v1";

// Models listed by the server that do not chat: they would be offered and then fail.
const NOT_CHAT = /embed|whisper|tts|dall-e|moderation|transcribe|realtime|audio|image|rerank/i;

function toWire(messages: Message[]): unknown[] {
  return messages.map((m) => {
    if (m.role === "assistant") {
      return {
        role: "assistant",
        content: m.content,
        ...(m.toolCalls?.length
          ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.arguments) } })) }
          : {}),
      };
    }
    if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
    return { role: m.role, content: m.content };
  });
}

function parseArguments(text: string): Record<string, any> {
  try {
    const parsed = JSON.parse(text || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {}; // the tool then reports what is missing, and the model corrects itself
  }
}

export function openaiProvider(id: string, config: ProviderConfig): Provider {
  const baseUrl = trimSlash(config.baseUrl ?? OPENAI_URL);
  const headers = () => bearer(id, config.apiKey);

  async function* chat({ model, messages, tools, effort, signal }: ChatRequest): AsyncGenerator<ChatChunk> {
    // `off` sends nothing: models that think by default cannot be told to stop through this API.
    const reasoning = effort && effort !== "off" ? effort : undefined;
    const response = await requestDroppingRejected(
      id,
      `${baseUrl}/chat/completions`,
      {
        headers: headers(),
        signal,
        body: {
          model,
          messages: toWire(messages),
          stream: true,
          stream_options: { include_usage: true },
          ...(tools.length ? { tools } : {}),
          ...(reasoning ? { reasoning_effort: reasoning } : { temperature: 0.1 }), // low temperature = more precise tool calls; reasoning models do not take one
        },
      },
      ["reasoning_effort", "stream_options", "temperature"],
    );

    const calls = new Map<number, { id?: string; name: string; args: string }>();
    for await (const event of readSse(response.body!)) {
      if (event.data === "[DONE]") break;
      const part = JSON.parse(event.data);
      if (part.error) throw new Error(`${id}: ${part.error.message ?? JSON.stringify(part.error)}`);
      const delta = part.choices?.[0]?.delta;
      const thinking = delta?.reasoning_content ?? delta?.reasoning;
      if (thinking) yield { type: "thinking", text: thinking };
      if (delta?.content) yield { type: "text", text: delta.content };
      for (const piece of delta?.tool_calls ?? []) {
        const call = calls.get(piece.index ?? 0) ?? { name: "", args: "" };
        call.id ??= piece.id;
        call.name += piece.function?.name ?? "";
        call.args += piece.function?.arguments ?? "";
        calls.set(piece.index ?? 0, call);
      }
      if (part.usage) yield { type: "usage", input: part.usage.prompt_tokens ?? 0, output: part.usage.completion_tokens ?? 0 };
    }
    for (const [, call] of [...calls].sort(([a], [b]) => a - b)) {
      yield { type: "tool_call", call: { id: call.id ?? `call_${randomBytes(4).toString("hex")}`, name: call.name, arguments: parseArguments(call.args) } };
    }
  }

  async function listModels(signal?: AbortSignal): Promise<ListedModel[]> {
    if (config.models?.length) return config.models.map((name) => ({ name })); // what the user wrote is taken as it is
    try {
      const { data } = await requestJson(id, `${baseUrl}/models`, { headers: headers(), signal });
      return (data ?? []).map((m: { id: string }) => (NOT_CHAT.test(m.id) ? { name: m.id, issue: "not a chat model" } : { name: m.id }));
    } catch (err) {
      if (err instanceof HttpError && [404, 405, 501].includes(err.status)) return []; // the server does not list its models: it still answers
      throw err;
    }
  }

  return { id, type: "openai", baseUrl, remote: !isLocalUrl(baseUrl), authoritativeCatalog: false, chat, listModels };
}
