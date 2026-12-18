import { PROVIDER_ID } from "./ref.js";
import type { ProviderConfig, ProviderType } from "./types.js";

export const PROVIDER_TYPES: ProviderType[] = ["ollama", "openai", "anthropic"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isProviderType = (value: unknown): value is ProviderType => PROVIDER_TYPES.includes(value as ProviderType);

function isHttpUrl(value: string): boolean {
  try {
    return /^https?:$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
}

// One provider as written in the file; null when it cannot be used. The file is hand-edited: it is checked, never trusted.
export function parseProvider(raw: unknown): ProviderConfig | null {
  if (!isRecord(raw) || !isProviderType(raw.type)) return null;
  const out: ProviderConfig = { type: raw.type };
  if (raw.baseUrl !== undefined) {
    if (typeof raw.baseUrl !== "string" || !isHttpUrl(raw.baseUrl)) return null;
    out.baseUrl = raw.baseUrl;
  }
  if (raw.apiKey !== undefined) {
    if (typeof raw.apiKey === "string") out.apiKey = raw.apiKey;
    else if (isRecord(raw.apiKey) && typeof raw.apiKey.env === "string" && raw.apiKey.env) out.apiKey = { env: raw.apiKey.env };
    else return null;
  }
  if (raw.models !== undefined) {
    if (!Array.isArray(raw.models) || !raw.models.every((m) => typeof m === "string" && m)) return null;
    out.models = raw.models as string[];
  }
  if (raw.contextWindow !== undefined) {
    if (!Number.isInteger(raw.contextWindow) || (raw.contextWindow as number) <= 0) return null;
    out.contextWindow = raw.contextWindow as number;
  }
  return out;
}

// undefined: the file says nothing about providers (a fresh install). Invalid entries are left out.
export function parseProviders(raw: unknown): Record<string, ProviderConfig> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, ProviderConfig> = {};
  for (const [id, entry] of Object.entries(raw)) {
    const parsed = PROVIDER_ID.test(id) ? parseProvider(entry) : null;
    if (parsed) out[id] = parsed;
  }
  return out;
}
