import * as fs from "node:fs";
import * as path from "node:path";
import { stateChanged } from "./hub.js";
import { CONFIG_FILE } from "./user-dir.js";
import { parseProviders } from "./providers/config.js";
import { DEFAULT_PROVIDER, joinRef, splitRef } from "./providers/ref.js";
import type { ProviderConfig } from "./providers/types.js";

export const TIERS = ["high", "medium", "low"] as const;
export type Tier = (typeof TIERS)[number];

export const EFFORTS = ["off", "low", "medium", "high"] as const;
export type Effort = (typeof EFFORTS)[number];

export type ModelConfig = { model: string; effort?: Effort };
// model is "<provider>/<model>", see providers/ref.ts.
export type TierConfig = { model?: string; effort?: Effort };
// providers is undefined on a fresh install. mcpServers passes through as is, unvalidated (src/mcp/config.ts does that).
export type Config = { providers?: Record<string, ProviderConfig>; models: Partial<Record<Tier, TierConfig>>; mcpServers?: Record<string, unknown> };


// A tier nobody set up falls back to medium: configuring one tier is enough to work, sub-agents included.
export function tierPreset(models: Config["models"], tier: Tier): TierConfig | undefined {
  const own = models[tier];
  const medium = models.medium;
  if (own?.model || !medium?.model) return own;
  return { model: medium.model, effort: own?.effort ?? medium.effort };
}

export const isEffort = (value: unknown): value is Effort => EFFORTS.includes(value as Effort);

const isRecord = (value: unknown): value is Record<string, any> => typeof value === "object" && value !== null && !Array.isArray(value);

function readRaw(file: string): Record<string, any> {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// The file may hold keys this version does not know (and API keys): rewriting it keeps everything else as it was.
// Only the owner can read it, because of the keys.
function updateRaw(file: string, change: (raw: Record<string, any>) => void): void {
  const raw = readRaw(file);
  change(raw);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n", { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  stateChanged();
}

// An effort of `null` clears the tier's setting.
export function setTierConfig(tier: Tier, patch: { model?: string; effort?: Effort | null }, file = CONFIG_FILE): void {
  updateRaw(file, (raw) => {
    const providers = parseProviders(raw.providers) ?? { [DEFAULT_PROVIDER]: { type: "ollama" } };
    const entry: Record<string, unknown> = isRecord(raw.models?.[tier]) ? { ...raw.models[tier] } : {};
    if (patch.model !== undefined) {
      const target = splitRef(patch.model, Object.keys(providers));
      if (!target) throw new Error(`Unknown provider in ${patch.model}`);
      entry.provider = target.provider;
      entry.model = target.model;
    }
    if (patch.effort === null) delete entry.effort;
    else if (patch.effort !== undefined) entry.effort = patch.effort;
    raw.models = { ...(isRecord(raw.models) ? raw.models : {}), [tier]: entry };
  });
}

// Adds or replaces a provider; a null config removes it.
export function setProviderConfig(id: string, config: ProviderConfig | null, file = CONFIG_FILE): void {
  updateRaw(file, (raw) => {
    // A file that lists no providers means a local Ollama: adding one must not make that disappear.
    const providers: Record<string, unknown> = isRecord(raw.providers) ? { ...raw.providers } : { [DEFAULT_PROVIDER]: { type: "ollama" } };
    if (config) providers[id] = config;
    else delete providers[id];
    raw.providers = providers;
  });
}

// Reread on every call: edits to the file apply at once, no restart needed.
// Also accepts the old format, where the tier was just the model name.
export function loadConfig(file = CONFIG_FILE): Config {
  const parsed = readRaw(file);
  const providers = parseProviders(parsed.providers);
  // Tier models come out as "<provider>/<model>", also when the file has the bare name of an Ollama model.
  const full = (model: string, provider?: string): string => {
    const ref = provider ? joinRef(provider, model) : model;
    const parts = splitRef(ref, Object.keys(providers ?? { [DEFAULT_PROVIDER]: 1 }));
    return parts ? joinRef(parts.provider, parts.model) : ref;
  };
  const models: Config["models"] = {};
  for (const tier of TIERS) {
    const entry = parsed.models?.[tier];
    if (typeof entry === "string") models[tier] = { model: full(entry) };
    else if (isRecord(entry)) {
      const model = typeof entry.model === "string" ? full(entry.model, typeof entry.provider === "string" ? entry.provider : undefined) : undefined;
      models[tier] = { ...(model ? { model } : {}), ...(isEffort(entry.effort) ? { effort: entry.effort } : {}) };
    }
  }
  const { mcpServers } = parsed;
  return { ...(providers ? { providers } : {}), models, ...(isRecord(mcpServers) ? { mcpServers } : {}) };
}
