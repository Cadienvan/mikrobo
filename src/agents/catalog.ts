import ollama, { ModelResponse } from "ollama";

export type CatalogModel = { name: string; issue?: string };

// Fields that /api/tags returns but the client types do not declare.
type ListedModel = ModelResponse & { capabilities?: string[]; remote_host?: string };
type Details = { capabilities?: string[]; retired?: boolean };

const DETAILS_TTL_MS = 10 * 60_000;
const SHOW_TIMEOUT_MS = 3000;
const cache = new Map<string, { at: number; details: Details }>();

async function inspect(name: string): Promise<Details> {
  const cached = cache.get(name);
  if (cached && Date.now() - cached.at < DETAILS_TTL_MS) return cached.details;

  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), SHOW_TIMEOUT_MS);
  });
  let details: Details;
  try {
    details = { capabilities: (await Promise.race([ollama.show({ model: name }), timeout])).capabilities };
  } catch (err: any) {
    if (!/retired/i.test(String(err?.message))) return {};
    details = { retired: true };
  } finally {
    clearTimeout(timer);
  }
  cache.set(name, { at: Date.now(), details });
  return details;
}

// A retired cloud model stays in the local list with its capabilities: only /api/show tells.
async function describe(model: ListedModel): Promise<CatalogModel> {
  const details = model.remote_host || !model.capabilities ? await inspect(model.name) : {};
  if (details.retired) return { name: model.name, issue: "retired" };
  const capabilities = model.capabilities ?? details.capabilities;
  return capabilities?.includes("tools") ? { name: model.name } : { name: model.name, issue: "no tools" };
}

export async function listCatalog(): Promise<CatalogModel[]> {
  return await Promise.all((await ollama.list()).models.map(describe));
}

export const usableNames = (catalog: CatalogModel[]): string[] => catalog.filter((m) => !m.issue).map((m) => m.name);

export function modelIssue(catalog: CatalogModel[], name: string): string | undefined {
  const model = catalog.find((m) => m.name === name);
  return model ? model.issue : "not installed";
}
