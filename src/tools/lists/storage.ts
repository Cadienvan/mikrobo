import * as fs from "node:fs/promises";
import * as path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");

function listPath(name: string): string {
  const slug = name.trim().toLowerCase().replace(/\s+/g, "-");
  if (!/^[a-z0-9_-]+$/.test(slug)) {
    throw new Error(`Nome lista non valido: "${name}" (ammessi lettere, numeri, spazi, - e _)`);
  }
  return path.join(DATA_DIR, `${slug}.json`);
}

export async function listExists(name: string): Promise<boolean> {
  return fs.access(listPath(name)).then(() => true, () => false);
}

export async function readList(name: string): Promise<string[]> {
  if (!(await listExists(name))) {
    throw new Error(`La lista "${name}" non esiste`);
  }
  return JSON.parse(await fs.readFile(listPath(name), "utf-8"));
}

export async function writeList(name: string, items: string[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(listPath(name), JSON.stringify(items, null, 2));
}

export async function listNames(): Promise<string[]> {
  const entries = await fs.readdir(DATA_DIR).catch(() => [] as string[]);
  return entries.filter((entry) => entry.endsWith(".json")).map((entry) => entry.slice(0, -".json".length)).sort();
}
