import { CatalogModel, ProviderProblem, scanProviders } from "./agents/catalog.js";
import { Config, TIERS, loadConfig, setProviderConfig } from "./config.js";
import { PROVIDER_ID } from "./providers/ref.js";
import { SUPPORTED_TYPES, createProviders } from "./providers/registry.js";
import { parseProvider } from "./providers/config.js";
import type { ProviderConfig, ProviderType } from "./providers/types.js";
import { CONFIG_FILE } from "./user-dir.js";

// Nothing can run until the medium tier has a model: every other tier, and every new tab, starts from it.
export const needsSetup = (config: Config): boolean => !config.models.medium?.model;

export type ProviderInput = {
  id: string;
  type: string;
  baseUrl?: string;
  apiKey?: string; // the key itself, saved in the config file
  apiKeyEnv?: string; // or the name of the environment variable that holds it
  models?: string[];
  contextWindow?: number; // tokens the model takes; only the page's usage bar reads it
};

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Adds or replaces a provider, from a form or a command: both go through the same checks.
export function saveProvider(input: ProviderInput, file = CONFIG_FILE): ProviderConfig {
  const id = input.id.trim();
  if (!PROVIDER_ID.test(id)) throw new Error(`Invalid provider name "${id}": lowercase letters and digits, with single - or _ between them (no dots or slashes).`);
  if (!SUPPORTED_TYPES.includes(input.type as ProviderType)) throw new Error(`Unsupported provider type "${input.type}". Use ${SUPPORTED_TYPES.join(", ")}.`);
  const apiKey = input.apiKey?.trim();
  const apiKeyEnv = input.apiKeyEnv?.trim();
  if (apiKey && apiKeyEnv) throw new Error("Give the key or the name of the variable that holds it, not both.");
  if (apiKeyEnv && !ENV_NAME.test(apiKeyEnv)) throw new Error(`"${apiKeyEnv}" is not an environment variable name.`);

  const type = input.type as ProviderType;
  const previous = loadConfig(file).providers?.[id];
  const keep = !apiKey && !apiKeyEnv && previous?.type === type ? previous.apiKey : undefined; // editing a provider keeps its key
  const models = (input.models ?? []).map((m) => m.trim()).filter(Boolean);
  const config = parseProvider({
    type,
    ...(input.baseUrl?.trim() ? { baseUrl: input.baseUrl.trim() } : {}),
    ...(apiKey ? { apiKey } : apiKeyEnv ? { apiKey: { env: apiKeyEnv } } : keep !== undefined ? { apiKey: keep } : {}),
    ...(models.length ? { models } : {}),
    ...(input.contextWindow !== undefined ? { contextWindow: input.contextWindow } : previous?.contextWindow && previous.type === type ? { contextWindow: previous.contextWindow } : {}),
  });
  if (!config) throw new Error("Invalid provider settings: the address must be an http or https URL, the context window a whole number of tokens.");
  setProviderConfig(id, config, file);
  return config;
}

export function removeProvider(id: string, file = CONFIG_FILE): void {
  const config = loadConfig(file);
  if (!Object.keys(config.providers ?? { ollama: 1 }).includes(id)) throw new Error(`No provider named "${id}".`);
  const using = TIERS.filter((t) => config.models[t]?.model?.startsWith(`${id}/`));
  if (using.length) throw new Error(`The ${using.join(" and ")} tier uses a model from ${id}: choose another model for it first.`);
  setProviderConfig(id, null, file);
}

export type ProviderView = {
  id: string;
  type: ProviderType;
  baseUrl: string;
  remote: boolean;
  key: "none" | "env" | "saved"; // never the key itself
  keyEnv?: string;
  keyMissing?: boolean; // the variable is not set
  models: string[] | null; // the list written in the config, if any
  usable: number;
  error?: string;
};
export type SetupView = { needed: boolean; types: ProviderType[]; providers: ProviderView[]; models: CatalogModel[]; problems: ProviderProblem[]; suggested?: string };

// What exists, what answers and what can be chosen: the same facts for the page and for /setup.
export async function describeSetup(file = CONFIG_FILE): Promise<SetupView> {
  const config = loadConfig(file);
  const providers = createProviders(config.providers);
  const { models, problems } = await scanProviders(providers);
  const configs = config.providers ?? { ollama: { type: "ollama" } as ProviderConfig };
  const views = [...providers.values()].map((p): ProviderView => {
    const c = configs[p.id];
    const key = c.apiKey === undefined ? "none" : typeof c.apiKey === "string" ? "saved" : "env";
    const keyEnv = typeof c.apiKey === "object" ? c.apiKey.env : undefined;
    return {
      id: p.id,
      type: p.type,
      baseUrl: p.baseUrl,
      remote: p.remote,
      key,
      ...(keyEnv ? { keyEnv, keyMissing: !process.env[keyEnv] } : {}),
      models: c.models ?? null,
      usable: models.filter((m) => m.provider === p.id && !m.issue).length,
      ...(problems.find((x) => x.provider === p.id) ? { error: problems.find((x) => x.provider === p.id)!.error } : {}),
    };
  });
  const usable = models.filter((m) => !m.issue);
  const needed = needsSetup(config);
  return { needed, types: SUPPORTED_TYPES, providers: views, models, problems, ...(needed && usable.length === 1 ? { suggested: usable[0].name } : {}) };
}
