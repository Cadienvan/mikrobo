import { Message } from "ollama";
import { denyAll } from "./approvals.js";
import { listCatalog, modelIssue } from "./agents/catalog.js";
import { MAIN_AGENT_ID } from "./agents/constants.js";
import { killSubAgent } from "./agents/registry.js";
import { SavedSession, newSession } from "./agents/sessions.js";
import { ModelConfig } from "./config.js";
import { Conversation, conversations, currentIfAny, runIn } from "./conversation.js";
import { publish, stateChanged } from "./hub.js";

type Runner = (conversation: Conversation) => Promise<void>;
let runner: Runner = async () => {};

// Il loop vive in index.ts: registrarlo qui evita che comandi e server dipendano da lui.
export const setRunner = (fn: Runner): void => {
  runner = fn;
};

// Il modello salvato con la sessione può non essere più utilizzabile: in quel caso resta quello della tab.
export async function resumableConfig(saved: SavedSession): Promise<{ config?: ModelConfig; note: string }> {
  if (!saved.config) return { note: "" };
  const catalog = await listCatalog().catch(() => null);
  const issue = catalog && modelIssue(catalog, saved.config.model);
  return issue
    ? { note: `\nIl modello della sessione, ${saved.config.model}, non è utilizzabile (${issue}): resta quello della tab.` }
    : { config: saved.config, note: `\nModello: ${saved.config.model} · effort ${saved.config.effort ?? "default"}` };
}

// Senza una configurazione propria, la nuova tab eredita modello ed effort da quella da cui viene aperta.
export function openConversation(sessionId?: string, history: Message[] = [], config?: ModelConfig): Conversation {
  const conversation = new Conversation(sessionId ?? newSession());
  const opener = currentIfAny();
  if (config ?? opener) conversation.setConfig((config ?? opener)!);
  if (!config) conversation.chosenTier = opener?.chosenTier;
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

// La tab passa a un'altra sessione: gli agenti della vecchia vengono fermati, non devono scrivere nella nuova.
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
  conversation.mcpEnabled.clear(); // una sessione nuova riparte dai default: nessun server MCP attivo
  conversation.scheduled = undefined;
  conversation.scheduleId = undefined;
  if (config) conversation.setConfig(config);
  const firstUser = history.find((m) => m.role === "user");
  conversation.title = "";
  if (firstUser) conversation.setTitleFrom(firstUser.content);
  publish({ type: "session", conversation });
  stateChanged();
}

// Ferma solo il turno dell'agente principale: la tab resta aperta e i sub-agent continuano.
export function stopTurn(conversation: Conversation): boolean {
  if (!conversation.turn) return false;
  conversation.turn.abort();
  denyAll(conversation, MAIN_AGENT_ID);
  return true;
}

export function startNewSession(conversation: Conversation): string {
  const id = newSession();
  resetSession(conversation, id, []);
  return id;
}

// L'ultima tab non si chiude: ne serve sempre una.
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
