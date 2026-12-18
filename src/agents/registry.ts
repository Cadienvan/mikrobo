import { randomBytes } from "node:crypto";
import type { Message } from "../providers/types.js";
import { denyAll } from "../approvals.js";
import { current } from "../conversation.js";
import { emit } from "./activity.js";
import { Effort, Tier } from "../config.js";
import { MAIN_AGENT_ID } from "./constants.js";
import { AgentMessage, createReader } from "./mailbox.js";

export type AgentStatus = "running" | "idle" | "finished" | "error" | "killed";

export type SubAgentInfo = {
  id: string;
  prompt: string;
  model: string;
  effort?: Effort;
  tier?: Tier;
  error?: string;
  status: AgentStatus;
  startedAt: string;
  controller: AbortController;
  unread: number; // messages for main written but not yet read
  rulesSeen: Set<string>; // subfolder rules already shown to this agent: lives as long as the context
  messages: Message[]; // kept after closing: a reopen resumes from here
  readFromSub: () => Promise<AgentMessage[]>;
  readFromMain: () => Promise<AgentMessage[]>;
};

export function registerSubAgent({ prompt, model, effort, tier }: Pick<SubAgentInfo, "prompt" | "model" | "effort" | "tier">): SubAgentInfo {
  const id = `agent-${randomBytes(4).toString("hex")}`;
  const info: SubAgentInfo = {
    id,
    prompt,
    model,
    effort,
    tier,
    status: "running",
    startedAt: new Date().toISOString(),
    controller: new AbortController(),
    unread: 0,
    rulesSeen: new Set(),
    messages: [],
    readFromSub: createReader(id, "to-main"),
    readFromMain: createReader(id, "to-sub"),
  };
  current().agents.set(id, info);
  emit(id, "spawn", prompt, model, undefined, { effort: effort ?? null, tier: tier ?? null });
  return info;
}

export function setStatus(info: SubAgentInfo, status: AgentStatus, error?: string): void {
  if (info.status === status) return;
  info.status = status;
  info.error = error;
  emit(info.id, "status", status, undefined, undefined, error ? { reason: error } : undefined);
}

export function isActive(info: SubAgentInfo): boolean {
  return info.status === "running" || info.status === "idle";
}

// Stops an active sub-agent. Returns false if it does not exist or had already ended.
export function killSubAgent(id: string): boolean {
  const target = current().agents.get(id);
  if (!target || !isActive(target)) return false;
  setStatus(target, "killed");
  target.controller.abort();
  denyAll(current(), id);
  return true;
}

export function getSubAgent(id: string): SubAgentInfo | undefined {
  return current().agents.get(id);
}

export function listSubAgents(): SubAgentInfo[] {
  return [...current().agents.values()];
}

export async function drainMainInbox(): Promise<AgentMessage[]> {
  const agents = listSubAgents();
  const batches = await Promise.all(agents.map((info) => info.readFromSub()));
  agents.forEach((info, i) => (info.unread -= batches[i].length));
  return batches.flat().filter((message) => message.to === MAIN_AGENT_ID);
}
