import { CONFIG_FILE } from "../config.js";
import { current } from "../conversation.js";
import type { AgentTool } from "../tools/models.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { McpManager } from "./client.js";
import { loadMcpConfig } from "./config.js";
import { buildMcpTools } from "./tools.js";

// Un manager per processo, condiviso da tutte le tab: i server sono processi, l'attivazione e le approvazioni sono per tab.
export const mcp = new McpManager({ load: () => loadMcpConfig(CONFIG_FILE, WORKSPACE) });

// I tool MCP della tab corrente, da unire ai tool nativi a ogni passo del loop.
export const mcpTools = (): Record<string, AgentTool> => buildMcpTools(current().mcpEnabled, mcp);
