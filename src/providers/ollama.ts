import { randomBytes } from "node:crypto";
import type { Effort } from "../config.js";
import { bearer, isLocalUrl, request, requestJson, trimSlash } from "./http.js";
import { readLines } from "./stream.js";
import type { ChatChunk, ChatRequest, ListedModel, Message, Provider, ProviderConfig } from "./types.js";

export const OLLAMA_URL = "http://127.0.0.1:11434";
export const NUM_CTX = 131072;

const SHOW_TIMEOUT_MS = 3000;
const DETAILS_TTL_MS = 10 * 60_000;

// Ollama's `think`: off disables reasoning, the others are the levels; undefined keeps the model's default.
export const toThink = (effort?: Effort): boolean | "low" | "medium" | "high" | undefined =>
  effort === undefined ? undefined : effort === "off" ? false : effort;

// Not every model supports `think`: in that case the call is repeated without it.
const rejectsThink = (err: any) => /think/i.test(String(err?.message));

function toWire(messages: Message[]): unknown[] {
  return messages.map((m) => {
    if (m.role === "assistant") {
      return {
        role: "assistant",
        content: m.content,
        ...(m.thinking ? { thinking: m.thinking } : {}),
        ...(m.toolCalls?.length ? { tool_calls: m.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.arguments } })) } : {}),
      };
    }
    if (m.role === "tool") return { role: "tool", content: m.content, ...(m.name ? { tool_name: m.name } : {}) };
    return m;
  });
}

type Details = { capabilities?: string[]; retired?: boolean };
const detailsCache = new Map<string, { at: number; details: Details }>();

export function ollamaProvider(id: string, config: Pick<ProviderConfig, "baseUrl" | "apiKey"> = {}): Provider {
  const baseUrl = trimSlash(config.baseUrl ?? OLLAMA_URL);
  const headers = () => bearer(id, config.apiKey); // a key is only for Ollama behind a gateway, or the cloud

  async function* chat({ model, messages, tools, effort, signal }: ChatRequest): AsyncGenerator<ChatChunk> {
    const think = toThink(effort);
    const open = (withThink: typeof think) =>
      request(id, `${baseUrl}/api/chat`, {
        headers: headers(),
        signal,
        body: {
          model,
          messages: toWire(messages),
          stream: true,
          tools,
          ...(withThink !== undefined ? { think: withThink } : {}),
          options: {
            num_ctx: NUM_CTX, // Essential so that files read are not truncated!
            temperature: 0.1, // Low temperature = much more precise tool calls
          },
        },
      });

    const response = await open(think).catch((err) => {
      if (think === undefined || signal.aborted || !rejectsThink(err)) throw err;
      return open(undefined);
    });

    for await (const line of readLines(response.body!)) {
      const part = JSON.parse(line);
      if (part.error) throw new Error(`${id}: ${part.error}`);
      const message = part.message;
      if (message?.thinking) yield { type: "thinking", text: message.thinking };
      for (const call of message?.tool_calls ?? []) {
        yield { type: "tool_call", call: { id: `call_${randomBytes(4).toString("hex")}`, name: call.function.name, arguments: call.function.arguments ?? {} } };
      }
      if (message?.content) yield { type: "text", text: message.content };
      if (part.prompt_eval_count !== undefined || part.eval_count !== undefined) {
        yield { type: "usage", input: part.prompt_eval_count ?? 0, output: part.eval_count ?? 0 };
      }
    }
  }

  async function inspect(name: string): Promise<Details> {
    const key = `${baseUrl}\0${name}`;
    const cached = detailsCache.get(key);
    if (cached && Date.now() - cached.at < DETAILS_TTL_MS) return cached.details;

    let details: Details;
    try {
      const shown = await requestJson(id, `${baseUrl}/api/show`, { headers: headers(), body: { model: name }, signal: AbortSignal.timeout(SHOW_TIMEOUT_MS) });
      details = { capabilities: shown.capabilities };
    } catch (err: any) {
      if (!/retired/i.test(String(err?.message))) return {};
      details = { retired: true };
    }
    detailsCache.set(key, { at: Date.now(), details });
    return details;
  }

  // A retired cloud model stays in the local list with its capabilities: only /api/show tells.
  async function describe(model: { name: string; capabilities?: string[]; remote_host?: string }): Promise<ListedModel> {
    const details = model.remote_host || !model.capabilities ? await inspect(model.name) : {};
    if (details.retired) return { name: model.name, issue: "retired" };
    const capabilities = model.capabilities ?? details.capabilities;
    return capabilities?.includes("tools") ? { name: model.name } : { name: model.name, issue: "no tools" };
  }

  return {
    id,
    type: "ollama",
    baseUrl,
    remote: !isLocalUrl(baseUrl),
    authoritativeCatalog: true,
    chat,
    listModels: async (signal) => {
      const { models } = await requestJson(id, `${baseUrl}/api/tags`, { headers: headers(), signal });
      return await Promise.all((models ?? []).map(describe));
    },
  };
}
