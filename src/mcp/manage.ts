import type { Conversation } from "../conversation.js";
import { McpServerInput, McpSource, isHttp, projectMcpFile, serverNamesIn, writeMcpServer } from "./config.js";
import { McpApi, refreshEnabled } from "./tools.js";

export type McpPlaces = {
  api: McpApi & { reload: () => Promise<void>; forgetLogin?: (url: string) => void };
  userFile: string;
  workspace: string;
};
export type AddRequest = McpServerInput & { name: string; scope: McpSource };

const isUrl = (word: string): boolean => /^https?:\/\//i.test(word);
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

// "Name: value": errors never repeat the value, it may be a token.
export function parseHeader(text: string): [string, string] {
  const at = text.indexOf(":");
  const key = at < 0 ? "" : text.slice(0, at).trim();
  if (!HEADER_NAME.test(key)) throw new Error(`invalid header${key ? ` "${key}"` : ""}: use "Name: value"`);
  return [key, text.slice(at + 1).trim()];
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const fileOf = (places: McpPlaces, scope: McpSource): string => (scope === "project" ? projectMcpFile(places.workspace) : places.userFile);
const label = (scope: McpSource) => (scope === "project" ? ".mikrobo/mcp.json" : "the user config");

// "KEY=VALUE": the value may contain "=". Errors never repeat the value: it may be a secret.
export function parseEnvPair(pair: string): [string, string] {
  const at = pair.indexOf("=");
  const key = at < 0 ? pair : pair.slice(0, at);
  if (at < 0 || !ENV_NAME.test(key)) throw new Error(`invalid env entry for "${ENV_NAME.test(key) ? key : "?"}": use KEY=VALUE`);
  return [key, pair.slice(at + 1)];
}

// Options (--project, --user, -e/--env KEY=VALUE, and for a URL -H/--header "Name: value", --client-id, --client-secret,
// --scope) come before the command; "--" ends them. The first two plain words are the name and the command, or the URL
// of a remote server; everything after the command is its arguments, as written.
export function parseAddArgs(tokens: string[]): AddRequest {
  let scope: McpSource = "user";
  const env: Record<string, string> = {};
  const headers: Record<string, string> = {};
  const oauth: { clientId?: string; clientSecret?: string; scope?: string } = {};
  const words: string[] = [];
  let optionsDone = false;
  let i = 0;
  const valueOf = (flag: string, what: string): string => {
    const value = tokens[++i];
    if (value === undefined) throw new Error(`missing ${what} after ${flag}`);
    return value;
  };
  for (; i < tokens.length && words.length < 2; i++) {
    const t = tokens[i];
    if (optionsDone || !t.startsWith("-")) words.push(t);
    else if (t === "--") optionsDone = true;
    else if (t === "--project" || t === "--user") scope = t === "--project" ? "project" : "user";
    else if (t === "-e" || t === "--env") {
      const [key, value] = parseEnvPair(valueOf(t, "KEY=VALUE"));
      env[key] = value;
    } else if (t === "-H" || t === "--header") {
      const [key, value] = parseHeader(valueOf(t, '"Name: value"'));
      headers[key] = value;
    } else if (t === "--client-id") oauth.clientId = valueOf(t, "the client id");
    else if (t === "--client-secret") oauth.clientSecret = valueOf(t, "the client secret");
    else if (t === "--scope") oauth.scope = valueOf(t, "the scope");
    else throw new Error(`unknown option: ${t}`);
  }
  const [name, command] = words;
  if (!name || !command) throw new Error("missing name or command");
  const remoteOnly = Object.keys(headers).length || Object.keys(oauth).length;
  if (isUrl(command)) {
    if (i < tokens.length) throw new Error("a URL takes no arguments");
    if (Object.keys(env).length) throw new Error("-e is for commands: a remote server takes -H");
    return { name, scope, url: command, headers, oauth };
  }
  if (remoteOnly) throw new Error("-H, --client-id, --client-secret and --scope are for a URL");
  return { name, scope, command, args: tokens.slice(i), env };
}

export async function addServer(places: McpPlaces, req: AddRequest): Promise<string> {
  const file = fileOf(places, req.scope);
  const { name, scope, ...input } = req;
  if (!("url" in input)) {
    const badKey = Object.keys(input.env ?? {}).find((k) => !ENV_NAME.test(k));
    if (badKey !== undefined) throw new Error(`invalid env variable name: ${badKey || "(empty)"}`);
  }
  if (serverNamesIn(file).includes(name)) {
    throw new Error(`Server \`${name}\` already exists in ${label(scope)}: remove it first`);
  }
  writeMcpServer(file, name, input);
  await places.api.reload();
  const shadowed = scope === "user" && serverNamesIn(projectMcpFile(places.workspace)).includes(name);
  const secrets = "url" in input ? input.headers : input.env;
  const secretNote = secrets && Object.keys(secrets).length ? ` ${"url" in input ? "Headers" : "Env"}: ${Object.keys(secrets).join(", ")}.` : "";
  const loginNote = "url" in input && !Object.keys(input.headers ?? {}).length ? " If it asks for a login, you get a link to sign in." : "";
  return [
    `Server \`${name}\` added to ${label(scope)}.${secretNote} It starts disabled: \`/mcp enable ${name}\` to use it in this tab.${loginNote}`,
    ...(shadowed ? [`Note: .mikrobo/mcp.json defines \`${name}\` too, and the project wins in this folder.`] : []),
  ].join("\n");
}

// Without a scope, the name must be in only one of the two files.
export async function removeServer(places: McpPlaces, conversation: Conversation, name: string, scope?: McpSource): Promise<string> {
  const where = (["project", "user"] as const).filter((s) => serverNamesIn(fileOf(places, s)).includes(name));
  const target = scope ?? (where.length === 1 ? where[0] : undefined);
  if (!where.length || (scope && !where.includes(scope))) throw new Error(`MCP server not found${scope ? ` in ${label(scope)}` : ""}: ${name}`);
  if (!target) throw new Error(`\`${name}\` is in both the user config and .mikrobo/mcp.json: add --user or --project`);
  const before = places.api.scan().servers.find((s) => s.name === name);
  writeMcpServer(fileOf(places, target), name, null);
  await places.api.reload();
  // The login goes with the server, unless another one still points at the same URL.
  if (before && isHttp(before) && before.source === target && !places.api.scan().servers.some((s) => isHttp(s) && s.url === before.url)) {
    places.api.forgetLogin?.(before.url);
  }
  await refreshEnabled(conversation, places.api);
  return `Server \`${name}\` removed from ${label(target)}.`;
}
