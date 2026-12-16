import { emit } from "./activity.js";
import { MAIN_AGENT_ID } from "./constants.js";
import { AgentMessage, createReader } from "./mailbox.js";

export type AgentStatus = "running" | "idle" | "finished" | "error" | "killed";

export type SubAgentInfo = {
  id: string;
  prompt: string;
  model: string;
  status: AgentStatus;
  startedAt: string;
  controller: AbortController;
  readFromSub: () => Promise<AgentMessage[]>;
};

const subAgents = new Map<string, SubAgentInfo>();
let counter = 0;

export function registerSubAgent(prompt: string, model: string): SubAgentInfo {
  const id = `agent-${++counter}`;
  const info: SubAgentInfo = {
    id,
    prompt,
    model,
    status: "running",
    startedAt: new Date().toISOString(),
    controller: new AbortController(),
    readFromSub: createReader(id, "to-main"),
  };
  subAgents.set(id, info);
  emit(id, "spawn", prompt, model);
  return info;
}

export function setStatus(info: SubAgentInfo, status: AgentStatus): void {
  if (info.status === status) return;
  info.status = status;
  emit(info.id, "status", status);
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
