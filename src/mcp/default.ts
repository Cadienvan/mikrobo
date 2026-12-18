import { CONFIG_FILE } from "../user-dir.js";
import { current } from "../conversation.js";
import type { AgentTool } from "../tools/models.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { McpManager } from "./client.js";
import { loadMcpConfig } from "./config.js";
import { buildMcpTools } from "./tools.js";

// One manager per process, shared by all tabs: servers are processes, activation and approvals are per tab.
export const mcp = new McpManager({ load: () => loadMcpConfig(CONFIG_FILE, WORKSPACE) });

// The current tab's MCP tools, merged with the native tools at every loop step.
export const mcpTools = (): Record<string, AgentTool> => buildMcpTools(current().mcpEnabled, mcp);
