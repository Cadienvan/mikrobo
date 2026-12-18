import * as fs from "node:fs";
import * as path from "node:path";

export type McpSource = "user" | "project";
// OAuth settings for a remote server: only for one that wants a pre-registered client, or a narrower scope.
// Without them MIKROBO registers itself with the server's authorization server (dynamic client registration).
export type McpOAuthConfig = { clientId?: string; clientSecret?: string; scope?: string };
export type McpStdioDef = { name: string; source: McpSource; command: string; args: string[]; env: Record<string, string> };
// A remote server over streamable HTTP. headers may hold a static token; otherwise the login is OAuth, from the page.
export type McpHttpDef = { name: string; source: McpSource; url: string; headers: Record<string, string>; oauth: McpOAuthConfig };
export type McpServerDef = McpStdioDef | McpHttpDef;
export const isHttp = (def: McpServerDef): def is McpHttpDef => "url" in def;
export type McpConfigScan = { servers: McpServerDef[]; problems: string[] };

// The name ends up in tool names (mcp__<server>__<tool>) and in commands: single - and _ separators only (never "__"), no spaces.
const SERVER_NAME = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/;
export const MAX_SERVER_NAME = 32;

export const projectMcpFile = (workspace: string): string => path.join(workspace, ".mikrobo", "mcp.json");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const isStringMap = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((v) => typeof v === "string");

// https only, except on this machine: a token must never travel in clear text. No credentials inside the URL.
export function checkServerUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return "url is not a valid URL";
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK.has(url.hostname))) {
    return "url must be https (http only for localhost)";
  }
  if (url.username || url.password) return "url must not contain credentials: use headers";
  return null;
}

function parseHttpEntry(name: string, source: McpSource, raw: Record<string, unknown>): McpHttpDef | string {
  if (raw.command !== undefined) return "give either command (stdio) or url (http), not both";
  if (typeof raw.url !== "string" || !raw.url.trim()) return "missing url (non-empty string)";
  const urlProblem = checkServerUrl(raw.url.trim());
  if (urlProblem) return urlProblem;

  const headers = raw.headers ?? {};
  if (!isStringMap(headers) || !Object.keys(headers).every((k) => HEADER_NAME.test(k))) {
    return "headers must be an object of header names and string values";
  }
  const oauth = raw.oauth ?? {};
  if (!isStringMap(oauth) || !Object.keys(oauth).every((k) => ["clientId", "clientSecret", "scope"].includes(k))) {
    return "oauth must be an object with clientId, clientSecret, scope (strings)";
  }
  if (oauth.clientSecret !== undefined && !oauth.clientId) return "oauth.clientSecret needs oauth.clientId";
  return { name, source, url: raw.url.trim(), headers, oauth };
}

// A problem never names env or header values: they could be secrets.
function parseEntry(name: string, source: McpSource, raw: unknown): McpServerDef | string {
  if (!SERVER_NAME.test(name) || name.length > MAX_SERVER_NAME) {
    return `invalid name (letters, digits, single - and _, at most ${MAX_SERVER_NAME} characters)`;
  }
  if (!isRecord(raw)) return "the configuration must be an object";
  if (raw.type === "sse") return "the SSE transport is not supported: use the server's streamable HTTP url";
  if (raw.type === "http" || raw.type === "streamable-http" || (raw.type === undefined && raw.url !== undefined)) {
    return parseHttpEntry(name, source, raw);
  }
  if (raw.type !== undefined && raw.type !== "stdio") return `transport "${String(raw.type)}" not supported: stdio or http`;
  if (raw.url !== undefined) return "give either command (stdio) or url (http), not both";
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

export type McpServerInput =
  | { command: string; args?: string[]; env?: Record<string, string> }
  | { url: string; headers?: Record<string, string>; oauth?: McpOAuthConfig };

const nonEmpty = <T extends object>(key: string, value: T | undefined) => (value && Object.keys(value).length ? { [key]: value } : {});
function toEntry(input: McpServerInput): Record<string, unknown> {
  if ("url" in input) return { type: "http", url: input.url, ...nonEmpty("headers", input.headers), ...nonEmpty("oauth", input.oauth) };
  return { command: input.command, ...(input.args?.length ? { args: input.args } : {}), ...nonEmpty("env", input.env) };
}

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
    const value = toEntry(entry);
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
