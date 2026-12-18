import type { Effort } from "../config.js";

export type ToolCall = { id: string; name: string; arguments: Record<string, any> };

// The conversation format shared by every provider: each adapter converts it to and from its wire format.
export type Message =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; thinking?: string; thinkingSignature?: string; toolCalls?: ToolCall[] }
  | { role: "tool"; content: string; toolCallId: string; name?: string };

export type ToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  };
};

export type ProviderType = "ollama" | "openai" | "anthropic";

export type ChatRequest = {
  model: string; // the model's name for the provider, without the provider prefix
  messages: Message[];
  tools: ToolDefinition[];
  effort?: Effort;
  signal: AbortSignal;
};

export type ChatChunk =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "thinking_signature"; signature: string }
  | { type: "tool_call"; call: ToolCall }
  | { type: "usage"; input: number; output: number };

export type ListedModel = { name: string; issue?: string };

export type Provider = {
  id: string;
  type: ProviderType;
  baseUrl: string;
  remote: boolean; // prompts and files leave this machine
  authoritativeCatalog: boolean; // true: a model that is not listed does not exist here (Ollama); false: the list may be incomplete
  chat(request: ChatRequest): AsyncIterable<ChatChunk>;
  listModels(signal?: AbortSignal): Promise<ListedModel[]>;
};

// What the user writes in mikrobo's config for one provider.
export type ProviderConfig = {
  type: ProviderType;
  baseUrl?: string;
  apiKey?: string | { env: string };
  models?: string[]; // models to offer when the server cannot list them
  contextWindow?: number;
};
