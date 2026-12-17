import * as fs from "node:fs";
import * as path from "node:path";

export type McpSource = "installation" | "project";
export type McpServerDef = {
  name: string;
  source: McpSource;
  command: string;
  args: string[];
  env: Record<string, string>;
};
export type McpConfigScan = { servers: McpServerDef[]; problems: string[] };

// The name ends up in tool names (mcp__<server>__<tool>) and in commands: single - and _ separators only (never "__"), no spaces.
const SERVER_NAME = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/;
export const MAX_SERVER_NAME = 32;

export const projectMcpFile = (workspace: string): string => path.join(workspace, ".mikrobo", "mcp.json");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// A problem never names env values: they could be secrets.
function parseEntry(name: string, source: McpSource, raw: unknown): McpServerDef | string {
  if (!SERVER_NAME.test(name) || name.length > MAX_SERVER_NAME) {
    return `invalid name (letters, digits, single - and _, at most ${MAX_SERVER_NAME} characters)`;
  }
  if (!isRecord(raw)) return "the configuration must be an object";
  if (raw.type !== undefined && raw.type !== "stdio") return `transport "${String(raw.type)}" not supported: stdio only`;
  if (raw.url !== undefined) return "remote servers (url) are not supported: stdio only";
  if (typeof raw.command !== "string" || !raw.command.trim()) return "missing command (non-empty string)";

  const args = raw.args ?? [];
  if (!Array.isArray(args) || !args.every((a) => typeof a === "string")) return "args must be a list of strings";

  const env = raw.env ?? {};
  if (!isRecord(env) || !Object.values(env).every((v) => typeof v === "string")) {
    return "env must be an object with string values";
  }
  return { name, source, command: raw.command.trim(), args: args as string[], env: env as Record<string, string> };
}

// A missing file is not a problem; an unreadable or non-JSON one is.
function readJson(file: string, label: string, problems: string[]): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch (err: any) {
    if (err?.code !== "ENOENT") problems.push(`${label}: unreadable file`);
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    problems.push(`${label}: not valid JSON`);
    return undefined;
  }
}

type Parsed = { valid: Map<string, McpServerDef>; names: Set<string> };

function parseServers(raw: unknown, source: McpSource, label: string, problems: string[]): Parsed {
  const out: Parsed = { valid: new Map(), names: new Set() };
  if (raw === undefined) return out;
  if (!isRecord(raw)) {
    problems.push(`${label}: mcpServers must be an object`);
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

// Install config (mcpServers in MIKROBO's file) and project config (.mikrobo/mcp.json).
// The project wins by name: even an invalid project entry shadows the install one,
// otherwise that project would run a command different from the one written there.
export function loadMcpConfig(installFile: string, workspace: string): McpConfigScan {
  const problems: string[] = [];
  const installRaw = readJson(installFile, path.basename(installFile), problems);
  const projectRaw = readJson(projectMcpFile(workspace), ".mikrobo/mcp.json", problems);

  const install = parseServers(isRecord(installRaw) ? installRaw.mcpServers : undefined, "installation", path.basename(installFile), problems);
  const project = parseServers(isRecord(projectRaw) ? projectRaw.mcpServers : undefined, "project", ".mikrobo/mcp.json", problems);

  const merged = new Map<string, McpServerDef>();
  for (const [name, def] of install.valid) if (!project.names.has(name)) merged.set(name, def);
  for (const [name, def] of project.valid) merged.set(name, def);
  return { servers: [...merged.values()].sort((a, b) => a.name.localeCompare(b.name)), problems };
}
