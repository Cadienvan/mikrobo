import { Providers, loadProviders, locate } from "../providers/registry.js";
import { joinRef } from "../providers/ref.js";

// name is "<provider>/<model>".
export type CatalogModel = { name: string; provider: string; issue?: string };
export type ProviderProblem = { provider: string; error: string };

const LIST_TIMEOUT_MS = 5000;

// A provider that does not answer is reported, it does not hide the others.
export async function scanProviders(providers: Providers = loadProviders()): Promise<{ models: CatalogModel[]; problems: ProviderProblem[] }> {
  const models: CatalogModel[] = [];
  const problems: ProviderProblem[] = [];
  await Promise.all(
    [...providers.values()].map(async (provider) => {
      try {
        for (const m of await provider.listModels(AbortSignal.timeout(LIST_TIMEOUT_MS))) {
          models.push({ name: joinRef(provider.id, m.name), provider: provider.id, ...(m.issue ? { issue: m.issue } : {}) });
        }
      } catch (err: any) {
        problems.push({ provider: provider.id, error: err.message });
      }
    }),
  );
  const order = [...providers.keys()];
  models.sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider) || a.name.localeCompare(b.name));
  return { models, problems };
}

// The full "<provider>/<model>" name of a model written with or without the provider; unchanged if no provider takes it.
export const canonicalRef = (ref: string, providers: Providers = loadProviders()): string => locate(ref, providers)?.ref ?? ref;

// What the user typed in /model or picked: a full name, or a bare model name when only one provider has it.
export function findModel(catalog: CatalogModel[], wanted: string, providers: Providers = loadProviders()): { ref: string } | { error: string } {
  const slash = wanted.indexOf("/");
  if (slash > 0 && providers.has(wanted.slice(0, slash))) return { ref: canonicalRef(wanted, providers) };
  const matches = catalog.filter((m) => m.name.slice(m.provider.length + 1) === wanted);
  if (matches.length > 1) return { error: `"${wanted}" exists in several providers (${matches.map((m) => m.name).join(", ")}): use the full name` };
  return { ref: matches[0]?.name ?? canonicalRef(wanted, providers) };
}

export const listCatalog = async (providers?: Providers): Promise<CatalogModel[]> => (await scanProviders(providers)).models;

export const usableNames = (catalog: CatalogModel[]): string[] => catalog.filter((m) => !m.issue).map((m) => m.name);

// A provider that lists its models completely (Ollama) knows what is installed. For the others the list may be partial or missing:
// an unlisted model is let through, and the server's own answer says if it does not exist.
export function modelIssue(catalog: CatalogModel[], ref: string, providers: Providers = loadProviders()): string | undefined {
  const target = locate(ref, providers);
  if (!target) return "unknown provider";
  const model = catalog.find((m) => m.name === target.ref);
  if (model) return model.issue;
  return target.provider.authoritativeCatalog ? "not installed" : undefined;
}
