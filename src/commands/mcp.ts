import { CONFIG_FILE } from "../user-dir.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { isHttp, splitCommandLine } from "../mcp/config.js";
import { McpLoginRequired } from "../mcp/client.js";
import { mcp } from "../mcp/default.js";
import { McpPlaces, addServer, parseAddArgs, removeServer } from "../mcp/manage.js";
import { disableServer, enableServer, refreshEnabled } from "../mcp/tools.js";
import { Command } from "./models.js";

const ADD_USAGE = "/mcp add [--project] [-e KEY=VALUE]... <name> <command> [args...]";
const ADD_URL_USAGE = "/mcp add [--project] [-H \"Name: value\"]... <name> <https-url>";
const USAGE = `Use \`/mcp\`, \`${ADD_USAGE}\`, \`${ADD_URL_USAGE}\`, \`/mcp remove <server> [--user|--project]\`, \`/mcp enable <server>\`, \`/mcp disable <server>\`, \`/mcp tools <server>\`, \`/mcp logout <server>\` or \`/mcp reload\`.`;

export const loginMessage = (err: McpLoginRequired): string =>
  `Server \`${err.server}\` needs a login: [open the login page](${err.authUrl}) and sign in. Once you are back, its tools are enabled in this tab.`;

export const mcpPlaces = (): McpPlaces => ({ api: mcp, userFile: CONFIG_FILE, workspace: WORKSPACE });

// As for schedules: the exact name, or a prefix matching only one.
function findServer(prefix: string): string {
  const names = mcp.scan().servers.map((s) => s.name);
  if (names.includes(prefix)) return prefix;
  const matches = names.filter((n) => n.startsWith(prefix));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error(`Ambiguous name: ${prefix} (${matches.join(", ")})`);
  throw new Error(`MCP server not configured: ${prefix}`);
}

const oneLine = (text: string, max = 100): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

export const mcpCommand: Command = {
  name: "mcp",
  description: "Manage MCP servers: list, add (local or remote), remove, enable for this tab, log out, reload the configuration",
  usage: "/mcp [add|remove|enable|disable|tools|logout|reload]",
  details: [
    `\`${ADD_USAGE}\`: adds a stdio server to the user config (or to \`.mikrobo/mcp.json\` with \`--project\`); options go before the name, everything after the command is passed to it as written; quote arguments with spaces. Example: \`/mcp add -e API_KEY=xyz files npx -y @modelcontextprotocol/server-filesystem .\``,
    `\`${ADD_URL_USAGE}\`: adds a remote server (streamable HTTP). With no header, a server that needs a login gives you a link at \`/mcp enable\`: you sign in in the browser and MIKROBO keeps the tokens (in mcp-auth.json in the user folder) and renews them. \`--client-id\`, \`--client-secret\` and \`--scope\` only for a server that wants a pre-registered OAuth app. Example: \`/mcp add linear https://mcp.linear.app/mcp\``,
    "`/mcp remove <server> [--user|--project]`: removes it from the file that defines it (the flag only when both do), and its login with it",
    "`/mcp logout <server>`: forgets the tokens of a remote server; the next `enable` asks for a login again",
    "`/mcp`: configured servers with source, status and whether they are enabled in this tab",
    "`/mcp enable <server>`: starts the server and brings its tools into the tab; every call asks for your approval (with \"always\" per tool, until the session ends)",
    "`/mcp disable <server>`: removes its tools from this tab; the process stays up for the other tabs",
    "`/mcp tools <server>`: lists the server's tools, even without enabling it (it starts it)",
    "`/mcp reload`: rereads the configuration, closes changed or removed servers and refreshes the tools of the enabled ones",
    "servers are defined in `mcpServers` of config.json in the user folder (~/.mikrobo, or MIKROBO_HOME) and in `.mikrobo/mcp.json` (the project wins by name); a server starts only with `enable` or `tools`",
  ],
  // env values may be secrets: the command line that carries them never reaches the session log.
  ephemeral: (args) => /^add(\s|$)/.test(args.trim()),
  async run(args, { conversation }) {
    const [action, target, ...extra] = args.trim().split(/\s+/).filter(Boolean);

    if (action === "add") {
      const tokens = splitCommandLine(args.trim().slice(action.length));
      if (!tokens.length) return `Use \`${ADD_USAGE}\`.`;
      let request;
      try {
        request = parseAddArgs(tokens);
      } catch (err: any) {
        throw new Error(`${err.message}. Use \`${ADD_USAGE}\`.`);
      }
      return addServer(mcpPlaces(), request);
    }

    if (action === "remove" && target) {
      const flags = extra.filter((f) => f === "--user" || f === "--project");
      if (flags.length !== extra.length || flags.length > 1) return USAGE;
      const scope = flags[0] === "--project" ? "project" : flags[0] === "--user" ? "user" : undefined;
      return removeServer(mcpPlaces(), conversation, target, scope);
    }

    if (!action) {
      const { servers, problems } = mcp.scan();
      if (!servers.length && !problems.length) {
        return `No MCP servers configured. Use \`${ADD_USAGE}\` or \`${ADD_URL_USAGE}\`, or add \`mcpServers\` to config.json in the user folder (~/.mikrobo, or MIKROBO_HOME) or to \`.mikrobo/mcp.json\`.`;
      }
      const rows = servers.map((s) => {
        const info = mcp.info(s.name);
        const active = conversation.mcpEnabled.has(s.name) ? `enabled (${conversation.mcpEnabled.get(s.name)!.length} tools)` : "not enabled";
        const state =
          info.status === "error" ? `error: ${info.error}` : info.status === "login" && info.authUrl ? `needs a login ([sign in](${info.authUrl}))` : info.status;
        const remote = isHttp(s) ? ` · ${s.url}${mcp.loggedIn(s.url) ? " · logged in" : ""}` : "";
        return `- \`${s.name}\` · ${s.source}${remote} · ${state} · ${active}`;
      });
      return [
        ...(rows.length ? ["MCP servers (status belongs to the process, shared across tabs; \"enabled\" applies to this tab):", ...rows] : []),
        ...(problems.length ? [...(rows.length ? [""] : []), "Problems:", ...problems.map((p) => `- ${p}`)] : []),
      ].join("\n");
    }

    if (action === "reload") {
      if (target) return USAGE;
      await mcp.reload();
      const report = await refreshEnabled(conversation, mcp);
      const { problems } = mcp.scan();
      return ["MCP configuration reloaded.", ...report.map((r) => `- ${r}`), ...problems.map((p) => `- Problem: ${p}`)].join("\n");
    }

    if ((action === "enable" || action === "disable" || action === "tools" || action === "logout") && target && !extra.length) {
      const name = findServer(target);
      if (action === "logout") {
        const forgot = await mcp.logout(name);
        disableServer(conversation, name);
        return forgot ? `Logged out of \`${name}\`: its tokens are forgotten.` : `No login saved for \`${name}\`.`;
      }
      if (action === "enable") {
        try {
          const count = await enableServer(conversation, mcp, name);
          return `Server \`${name}\` enabled in this tab: ${count} tools. Every call asks for your approval.`;
        } catch (err) {
          if (err instanceof McpLoginRequired) return loginMessage(err);
          throw err;
        }
      }
      if (action === "disable") {
        return disableServer(conversation, name) ? `Server \`${name}\` disabled in this tab.` : `Server \`${name}\` was not enabled in this tab.`;
      }
      let tools;
      try {
        tools = await mcp.tools(name);
      } catch (err) {
        if (err instanceof McpLoginRequired) return loginMessage(err).replace(/ Once you are back.*$/, "");
        throw err;
      }
      const active = conversation.mcpEnabled.has(name) ? "" : `\n\nNot enabled in this tab: \`/mcp enable ${name}\` to use them.`;
      return tools.length
        ? `Tools of \`${name}\`:\n${tools.map((t) => `- \`${t.name}\`${t.description ? ` — ${oneLine(t.description)}` : ""}`).join("\n")}${active}`
        : `Server \`${name}\` exposes no tools.${active}`;
    }

    return USAGE;
  },
};
