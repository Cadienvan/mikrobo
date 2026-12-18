import type { Conversation } from "../conversation.js";
import { McpServerInput, McpSource, projectMcpFile, serverNamesIn, writeMcpServer } from "./config.js";
import { McpApi, refreshEnabled } from "./tools.js";

export type McpPlaces = { api: McpApi & { reload: () => Promise<void> }; userFile: string; workspace: string };
export type AddRequest = McpServerInput & { name: string; scope: McpSource };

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

// Options (--project, --user, -e/--env KEY=VALUE) come before the command; "--" ends them.
// The first two plain words are the name and the command; everything after the command is its arguments, as written.
export function parseAddArgs(tokens: string[]): AddRequest {
  let scope: McpSource = "user";
  const env: Record<string, string> = {};
  const words: string[] = [];
  let optionsDone = false;
  let i = 0;
  for (; i < tokens.length && words.length < 2; i++) {
    const t = tokens[i];
    if (optionsDone || !t.startsWith("-")) words.push(t);
    else if (t === "--") optionsDone = true;
    else if (t === "--project" || t === "--user") scope = t === "--project" ? "project" : "user";
    else if (t === "-e" || t === "--env") {
      const pair = tokens[++i];
      if (pair === undefined) throw new Error(`missing KEY=VALUE after ${t}`);
      const [key, value] = parseEnvPair(pair);
      env[key] = value;
    } else throw new Error(`unknown option: ${t}`);
  }
  const [name, command] = words;
  if (!name || !command) throw new Error("missing name or command");
  return { name, scope, command, args: tokens.slice(i), env };
}

export async function addServer(places: McpPlaces, req: AddRequest): Promise<string> {
  const file = fileOf(places, req.scope);
  const badKey = Object.keys(req.env ?? {}).find((k) => !ENV_NAME.test(k));
  if (badKey !== undefined) throw new Error(`invalid env variable name: ${badKey || "(empty)"}`);
  if (serverNamesIn(file).includes(req.name)) {
    throw new Error(`Server \`${req.name}\` already exists in ${label(req.scope)}: remove it first`);
  }
  writeMcpServer(file, req.name, { command: req.command, args: req.args, env: req.env });
  await places.api.reload();
  const shadowed = req.scope === "user" && serverNamesIn(projectMcpFile(places.workspace)).includes(req.name);
  const envNote = req.env && Object.keys(req.env).length ? ` Env: ${Object.keys(req.env).join(", ")}.` : "";
  return [
    `Server \`${req.name}\` added to ${label(req.scope)}.${envNote} It starts disabled: \`/mcp enable ${req.name}\` to use it in this tab.`,
    ...(shadowed ? [`Note: .mikrobo/mcp.json defines \`${req.name}\` too, and the project wins in this folder.`] : []),
  ].join("\n");
}

// Without a scope, the name must be in only one of the two files.
export async function removeServer(places: McpPlaces, conversation: Conversation, name: string, scope?: McpSource): Promise<string> {
  const where = (["project", "user"] as const).filter((s) => serverNamesIn(fileOf(places, s)).includes(name));
  const target = scope ?? (where.length === 1 ? where[0] : undefined);
  if (!where.length || (scope && !where.includes(scope))) throw new Error(`MCP server not found${scope ? ` in ${label(scope)}` : ""}: ${name}`);
  if (!target) throw new Error(`\`${name}\` is in both the user config and .mikrobo/mcp.json: add --user or --project`);
  writeMcpServer(fileOf(places, target), name, null);
  await places.api.reload();
  await refreshEnabled(conversation, places.api);
  return `Server \`${name}\` removed from ${label(target)}.`;
}
