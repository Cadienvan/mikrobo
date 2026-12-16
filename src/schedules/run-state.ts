import type { AgentMessage } from "../agents/mailbox.js";
import { SubAgentInfo, isActive } from "../agents/registry.js";
import type { Conversation, ScheduledRun } from "../conversation.js";
import type { Outcome } from "./store.js";

// Un sub-agent risulta concluso prima che il suo risultato arrivi a main: finché c'è un messaggio non letto il lavoro continua.
export const isWorking = (agent: SubAgentInfo): boolean => isActive(agent) || agent.unread > 0;

export const isIdle = (c: Conversation): boolean =>
  !c.turn &&
  !c.inCommand &&
  !c.webInputs.length &&
  !c.backlog.length &&
  !c.pending.length &&
  !c.questions.length &&
  ![...c.agents.values()].some(isWorking);

export const isWorkDone = (c: Conversation, { outcome, awaited }: ScheduledRun): boolean =>
  outcome !== undefined &&
  !c.turn &&
  !c.backlog.length &&
  ![...c.agents.values()].some((agent) => isWorking(agent) && (awaited?.has(agent.id) ?? true));

// Il primo input è il prompt dello schedule, i successivi sono dell'utente che prosegue la chat.
export function noteInput({ scheduled, agents }: Conversation): void {
  if (!scheduled) return;
  if (scheduled.started) scheduled.awaited ??= new Set([...agents.values()].filter(isWorking).map((a) => a.id));
  scheduled.started = true;
}

export function noteDelivery({ scheduled }: Conversation, messages: AgentMessage[]): void {
  if (scheduled && messages.some((m) => scheduled.awaited?.has(m.from) ?? true)) scheduled.delivered = true;
}

// Da chiamare a turno già chiuso. Se l'utente prosegue la chat, contano solo i turni che elaborano i risultati attesi dallo schedule,
// e con loro gli agenti avviati in quei turni.
export function noteTurnEnd(conversation: Conversation, agentsBefore: Set<string>, outcome: Outcome, text: string): void {
  const { scheduled, agents, closed } = conversation;
  if (!scheduled || (scheduled.awaited && !scheduled.delivered)) return;
  scheduled.delivered = false;
  scheduled.outcome = closed ? "stopped" : outcome;
  scheduled.text = text || scheduled.text;
  if (scheduled.awaited) for (const id of agents.keys()) if (!agentsBefore.has(id)) scheduled.awaited.add(id);
  scheduled.complete = !closed && isWorkDone(conversation, scheduled);
}
