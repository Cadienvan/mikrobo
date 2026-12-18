import * as fs from "node:fs";
import * as path from "node:path";

export type McpSource = "user" | "project";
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

// User config (mcpServers in MIKROBO's config.json) and project config (.mikrobo/mcp.json).
// The project wins by name: even an invalid project entry shadows the user one,
// otherwise that project would run a command different from the one written there.
export function loadMcpConfig(userFile: string, workspace: string): McpConfigScan {
  const problems: string[] = [];
  const userRaw = readJson(userFile, path.basename(userFile), problems);
  const projectRaw = readJson(projectMcpFile(workspace), ".mikrobo/mcp.json", problems);

  const user = parseServers(isRecord(userRaw) ? userRaw.mcpServers : undefined, "user", path.basename(userFile), problems);
  const project = parseServers(isRecord(projectRaw) ? projectRaw.mcpServers : undefined, "project", ".mikrobo/mcp.json", problems);

  const merged = new Map<string, McpServerDef>();
  for (const [name, def] of user.valid) if (!project.names.has(name)) merged.set(name, def);
  for (const [name, def] of project.valid) merged.set(name, def);
  return { servers: [...merged.values()].sort((a, b) => a.name.localeCompare(b.name)), problems };
}

export type McpServerInput = { command: string; args?: string[]; env?: Record<string, string> };

// Adds (entry) or removes (null) one server in a config file, keeping every other key as it was.
// A file that exists but is not a JSON object is never overwritten: it may hold API keys.
// Created only readable by the owner: env values may be secrets.
export function writeMcpServer(file: string, name: string, entry: McpServerInput | null): void {
  let raw: Record<string, unknown> = {};
  let text: string | undefined;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch (err: any) {
    if (err?.code !== "ENOENT") throw new Error(`${path.basename(file)}: unreadable file`);
  }
  if (text !== undefined) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`${path.basename(file)}: not valid JSON, fix it by hand first`);
    }
    if (!isRecord(parsed)) throw new Error(`${path.basename(file)}: not a JSON object, fix it by hand first`);
    raw = parsed;
  }
  if (raw.mcpServers !== undefined && !isRecord(raw.mcpServers)) throw new Error(`${path.basename(file)}: mcpServers must be an object`);
  const servers: Record<string, unknown> = { ...((raw.mcpServers as Record<string, unknown>) ?? {}) };
  if (entry) {
    const value = { command: entry.command, ...(entry.args?.length ? { args: entry.args } : {}), ...(entry.env && Object.keys(entry.env).length ? { env: entry.env } : {}) };
    const parsed = parseEntry(name, "user", value);
    if (typeof parsed === "string") throw new Error(`server "${name}": ${parsed}`);
    servers[name] = value;
  } else {
    delete servers[name];
  }
  raw.mcpServers = servers;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n", { mode: 0o600 });
}

// The servers written in one file, valid or not: to know where a name is defined.
export function serverNamesIn(file: string): string[] {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf-8"));
    return isRecord(raw) && isRecord(raw.mcpServers) ? Object.keys(raw.mcpServers) : [];
  } catch {
    return [];
  }
}

// Shell-like split of a command line: spaces separate, '...' and "..." group, \ escapes in "..." and outside quotes.
export function splitCommandLine(text: string): string[] {
  const out: string[] = [];
  let current = "";
  let started = false;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else current += ch;
    } else if (ch === "\\" && i + 1 < text.length && (quote === null || /["\\$`]/.test(text[i + 1]))) {
      current += text[++i];
      started = true;
    } else if (quote === '"') {
      if (ch === '"') quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started) out.push(current);
      current = "";
      started = false;
    } else {
      current += ch;
      started = true;
    }
  }
  if (quote) throw new Error(`unclosed ${quote} quote`);
  if (started) out.push(current);
  return out;
}
