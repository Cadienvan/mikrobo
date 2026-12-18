import type { Message } from "./providers/types.js";
import { denyAll } from "./approvals.js";
import { canonicalRef, listCatalog, modelIssue } from "./agents/catalog.js";
import { MAIN_AGENT_ID } from "./agents/constants.js";
import { killSubAgent } from "./agents/registry.js";
import { SavedSession, newSession } from "./agents/sessions.js";
import { WORKSPACE } from "./tools/files/paths.js";
import { applyTier } from "./agents/model.js";
import { ModelConfig } from "./config.js";
import { Conversation, conversations, currentIfAny, runIn } from "./conversation.js";
import { publish, stateChanged } from "./hub.js";

type Runner = (conversation: Conversation) => Promise<void>;
let runner: Runner = async () => {};

// The loop lives in index.ts: registering it here keeps commands and server from depending on it.
export const setRunner = (fn: Runner): void => {
  runner = fn;
};

// The model saved with the session may no longer be usable: in that case the tab's model stays.
export async function resumableConfig(saved: SavedSession): Promise<{ config?: ModelConfig; note: string }> {
  if (!saved.config) return { note: "" };
  const model = canonicalRef(saved.config.model);
  const issue = modelIssue(await listCatalog(), model);
  return issue
    ? { note: `\nThe session's model, ${model}, is not usable (${issue}): keeping the tab's model.` }
    : { config: { ...saved.config, model }, note: `\nModel: ${model} · effort ${saved.config.effort ?? "default"}` };
}

// Without its own config, the new tab inherits model and effort from the tab it is opened from.
export function openConversation(sessionId?: string, history: Message[] = [], config?: ModelConfig): Conversation {
  const conversation = new Conversation(sessionId ?? newSession(WORKSPACE));
  const opener = currentIfAny();
  if (config) conversation.setConfig(config);
  else if (opener?.model) {
    conversation.setConfig(opener);
    conversation.chosenTier = opener.chosenTier;
  } else applyTier("medium", conversation); // a tab with nothing to inherit starts on the medium tier
  conversation.messages.push(...history);
  const firstUser = history.find((m) => m.role === "user");
  if (firstUser) conversation.setTitleFrom(firstUser.content);
  conversations.set(conversation.tabId, conversation);
  void runner(conversation);
  stateChanged();
  return conversation;
}

function stopAgents(conversation: Conversation): void {
  runIn(conversation, () => {
    for (const id of conversation.agents.keys()) killSubAgent(id);
    denyAll(conversation);
  });
}

// The tab switches to another session: the old session's agents are stopped, they must not write into the new one.
export function resetSession(conversation: Conversation, sessionId: string, history: Message[], config?: ModelConfig): void {
  stopAgents(conversation);
  conversation.agents.clear();
  conversation.sessionId = sessionId;
  conversation.messages.splice(1, conversation.messages.length, ...history);
  conversation.lastUsage = undefined;
  conversation.recordedConfig = "";
  conversation.backlog = [];
  conversation.notes = [];
  conversation.alwaysAllowed.clear();
  conversation.rulesSeen.clear();
  conversation.mcpEnabled.clear(); // a new session starts from the defaults: no MCP server enabled
  conversation.scheduled = undefined;
  conversation.scheduleId = undefined;
  if (config) conversation.setConfig(config);
  const firstUser = history.find((m) => m.role === "user");
  conversation.title = "";
  if (firstUser) conversation.setTitleFrom(firstUser.content);
  publish({ type: "session", conversation });
  stateChanged();
}

// Stops only the main agent's turn: the tab stays open and sub-agents keep going.
export function stopTurn(conversation: Conversation): boolean {
  if (!conversation.turn) return false;
  conversation.turn.abort();
  denyAll(conversation, MAIN_AGENT_ID);
  return true;
}

export function startNewSession(conversation: Conversation): string {
  const id = newSession(WORKSPACE);
  resetSession(conversation, id, []);
  return id;
}

// The last tab cannot be closed: there must always be one.
export function closeConversation(conversation: Conversation): boolean {
  if (conversations.size <= 1 || !conversations.has(conversation.tabId)) return false;
  stopAgents(conversation);
  conversation.closed = true;
  conversation.controller.abort();
  conversation.wake?.();
  conversations.delete(conversation.tabId);
  stateChanged();
  return true;
}

export const sessionOpenIn = (sessionId: string): Conversation | undefined =>
  [...conversations.values()].find((c) => c.sessionId === sessionId);
