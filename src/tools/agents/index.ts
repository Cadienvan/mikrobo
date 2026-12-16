import { AgentTool } from "#tools/models.js";
import agentKill from "./kill.js";
import agentList from "./list.js";
import agentReopen from "./reopen.js";
import agentSend from "./send.js";
import agentSpawn from "./spawn.js";
import modelsList from "./models-list.js";

export default {
  agent_spawn: agentSpawn,
  agent_send: agentSend,
  agent_reopen: agentReopen,
  agent_list: agentList,
  agent_kill: agentKill,
  models_list: modelsList,
} as Record<string, AgentTool>;
