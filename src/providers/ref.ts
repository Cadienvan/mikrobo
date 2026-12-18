export const DEFAULT_PROVIDER = "ollama";

// Provider ids stay clear of dots and slashes, so a model name like "hf.co/org/model" is never taken for a provider prefix.
export const PROVIDER_ID = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

// A model is named "<provider>/<model>" everywhere inside MIKROBO.
export const joinRef = (provider: string, model: string): string => `${provider}/${model}`;

// A name without a known provider prefix belongs to Ollama, as it did before there were other providers.
export function splitRef(ref: string, providerIds: Iterable<string>): { provider: string; model: string } | undefined {
  const ids = new Set(providerIds);
  const slash = ref.indexOf("/");
  if (slash > 0 && ids.has(ref.slice(0, slash))) return { provider: ref.slice(0, slash), model: ref.slice(slash + 1) };
  return ids.has(DEFAULT_PROVIDER) && ref ? { provider: DEFAULT_PROVIDER, model: ref } : undefined;
}
