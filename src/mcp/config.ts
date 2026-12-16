import * as fs from "node:fs";
import * as path from "node:path";

export type McpSource = "installazione" | "progetto";
export type McpServerDef = {
  name: string;
  source: McpSource;
  command: string;
  args: string[];
  env: Record<string, string>;
};
export type McpConfigScan = { servers: McpServerDef[]; problems: string[] };

// Il nome finisce nei nomi dei tool (mcp__<server>__<tool>) e nei comandi: separatori - e _ solo singoli (mai "__"), niente spazi.
const SERVER_NAME = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/;
export const MAX_SERVER_NAME = 32;

export const projectMcpFile = (workspace: string): string => path.join(workspace, ".mikrobo", "mcp.json");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Un problema non nomina mai i valori di env: potrebbero essere segreti.
function parseEntry(name: string, source: McpSource, raw: unknown): McpServerDef | string {
  if (!SERVER_NAME.test(name) || name.length > MAX_SERVER_NAME) {
    return `nome non valido (lettere, cifre, - e _ singoli, al massimo ${MAX_SERVER_NAME} caratteri)`;
  }
  if (!isRecord(raw)) return "la configurazione deve essere un oggetto";
  if (raw.type !== undefined && raw.type !== "stdio") return `trasporto "${String(raw.type)}" non supportato: solo stdio`;
  if (raw.url !== undefined) return "i server remoti (url) non sono supportati: solo stdio";
  if (typeof raw.command !== "string" || !raw.command.trim()) return "manca command (stringa non vuota)";

  const args = raw.args ?? [];
  if (!Array.isArray(args) || !args.every((a) => typeof a === "string")) return "args deve essere un elenco di stringhe";

  const env = raw.env ?? {};
  if (!isRecord(env) || !Object.values(env).every((v) => typeof v === "string")) {
    return "env deve essere un oggetto con valori stringa";
  }
  return { name, source, command: raw.command.trim(), args: args as string[], env: env as Record<string, string> };
}

// Un file mancante non è un problema; uno illeggibile o non JSON sì.
function readJson(file: string, label: string, problems: string[]): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch (err: any) {
    if (err?.code !== "ENOENT") problems.push(`${label}: file illeggibile`);
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    problems.push(`${label}: non è un JSON valido`);
    return undefined;
  }
}

type Parsed = { valid: Map<string, McpServerDef>; names: Set<string> };

function parseServers(raw: unknown, source: McpSource, label: string, problems: string[]): Parsed {
  const out: Parsed = { valid: new Map(), names: new Set() };
  if (raw === undefined) return out;
  if (!isRecord(raw)) {
    problems.push(`${label}: mcpServers deve essere un oggetto`);
    return out;
  }
  for (const [name, entry] of Object.entries(raw)) {
    out.names.add(name);
    const parsed = parseEntry(name, source, entry);
    if (typeof parsed === "string") problems.push(`${label}, server "${name}": ${parsed}`);
    else out.valid.set(name, parsed);
  }
  return out;
}

// Config di installazione (mcpServers nel file di MIKROBO) e di progetto (.mikrobo/mcp.json).
// Il progetto vince per nome: anche una voce di progetto non valida oscura quella dell'installazione,
// altrimenti in quel progetto girerebbe un comando diverso da quello scritto.
export function loadMcpConfig(installFile: string, workspace: string): McpConfigScan {
  const problems: string[] = [];
  const installRaw = readJson(installFile, path.basename(installFile), problems);
  const projectRaw = readJson(projectMcpFile(workspace), ".mikrobo/mcp.json", problems);

  const install = parseServers(isRecord(installRaw) ? installRaw.mcpServers : undefined, "installazione", path.basename(installFile), problems);
  const project = parseServers(isRecord(projectRaw) ? projectRaw.mcpServers : undefined, "progetto", ".mikrobo/mcp.json", problems);

  const merged = new Map<string, McpServerDef>();
  for (const [name, def] of install.valid) if (!project.names.has(name)) merged.set(name, def);
  for (const [name, def] of project.valid) merged.set(name, def);
  return { servers: [...merged.values()].sort((a, b) => a.name.localeCompare(b.name)), problems };
}
