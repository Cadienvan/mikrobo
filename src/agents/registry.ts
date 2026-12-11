import { AgentMessage, MAIN_AGENT_ID, createReader } from "./mailbox.js";

export type AgentStatus = "running" | "idle" | "finished" | "error" | "killed";

export type SubAgentInfo = {
  id: string;
  prompt: string;
  status: AgentStatus;
  startedAt: string;
  controller: AbortController;
  readFromSub: () => Promise<AgentMessage[]>;
};

const subAgents = new Map<string, SubAgentInfo>();
let counter = 0;

export function registerSubAgent(prompt: string): SubAgentInfo {
  const id = `agent-${++counter}`;
  const info: SubAgentInfo = {
    id,
    prompt,
    status: "running",
    startedAt: new Date().toISOString(),
    controller: new AbortController(),
    readFromSub: createReader(id, "to-main"),
  };
  subAgents.set(id, info);
  return info;
}

export function isActive(info: SubAgentInfo): boolean {
  return info.status === "running" || info.status === "idle";
}

export function getSubAgent(id: string): SubAgentInfo | undefined {
  return subAgents.get(id);
}

export function listSubAgents(): SubAgentInfo[] {
  return [...subAgents.values()];
}

export async function drainMainInbox(): Promise<AgentMessage[]> {
  const batches = await Promise.all(listSubAgents().map((info) => info.readFromSub()));
  return batches.flat().filter((message) => message.to === MAIN_AGENT_ID);
}
