import * as path from "node:path";
import { CONFIG_FILE, USER_DIR } from "../user-dir.js";
import { current } from "../conversation.js";
import type { AgentTool } from "../tools/models.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { McpManager } from "./client.js";
import { loadMcpConfig } from "./config.js";
import { buildMcpTools } from "./tools.js";

// Where the authorization server sends the browser back after a login: the page's own server, once it listens.
let redirectUrl: string | undefined;
export const setOAuthRedirect = (url: string): void => void (redirectUrl = url);

// One manager per process, shared by all tabs: servers are processes, activation and approvals are per tab.
// Remote servers' tokens live in the user folder, next to the config, only readable by the owner.
export const mcp = new McpManager({
  load: () => loadMcpConfig(CONFIG_FILE, WORKSPACE),
  authFile: path.join(USER_DIR, "mcp-auth.json"),
  redirectUrl: () => redirectUrl,
});

// The current tab's MCP tools, merged with the native tools at every loop step.
export const mcpTools = (): Record<string, AgentTool> => buildMcpTools(current().mcpEnabled, mcp);
