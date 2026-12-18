import { loadConfig } from "../config.js";
import { CONFIG_FILE } from "../user-dir.js";
import { anthropicProvider } from "./anthropic.js";
import { ollamaProvider } from "./ollama.js";
import { openaiProvider } from "./openai.js";
import { DEFAULT_PROVIDER, joinRef, splitRef } from "./ref.js";
import type { Provider, ProviderConfig, ProviderType } from "./types.js";

export type Providers = Map<string, Provider>;
export type Target = { provider: Provider; model: string; ref: string };

// The types that have an adapter.
export const SUPPORTED_TYPES: ProviderType[] = ["ollama", "openai", "anthropic"];

function build(id: string, config: ProviderConfig): Provider {
  switch (config.type) {
    case "ollama":
      return ollamaProvider(id, config);
    case "openai":
      return openaiProvider(id, config);
    case "anthropic":
      return anthropicProvider(id, config);
    default:
      throw new Error(`Provider type not supported: ${config.type}`);
  }
}

// A file with no providers is a fresh install: a local Ollama is assumed, so it can be found and offered.
export function createProviders(configs: Record<string, ProviderConfig> | undefined): Providers {
  const entries = Object.entries(configs ?? { [DEFAULT_PROVIDER]: { type: "ollama" } as ProviderConfig });
  return new Map(entries.map(([id, config]) => [id, build(id, config)]));
}

export const loadProviders = (file = CONFIG_FILE): Providers => createProviders(loadConfig(file).providers);

export function locate(ref: string, providers: Providers): Target | undefined {
  const parts = splitRef(ref, providers.keys());
  const provider = parts && providers.get(parts.provider);
  return provider && parts ? { provider, model: parts.model, ref: joinRef(provider.id, parts.model) } : undefined;
}

export function resolveTarget(ref: string, providers: Providers): Target {
  const target = locate(ref, providers);
  if (!target) {
    const known = [...providers.keys()].join(", ") || "none configured";
    throw new Error(`No provider for the model "${ref}" (providers: ${known}). Use <provider>/<model>.`);
  }
  return target;
}
