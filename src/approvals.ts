import { emit } from "./agents/activity.js";
import { Conversation, current } from "./conversation.js";
import { stateChanged } from "./hub.js";

export type Answer = "yes" | "no" | "always";

export type ApprovalRequest = {
  agentId: string;
  title: string;
  detail?: string;
  allowAlways: boolean;
};

export type Pending = {
  id: number;
  request: ApprovalRequest;
  resolve: (answer: Answer) => void;
};

export type PendingView = { id: number; agent: string; title: string; detail?: string; allowAlways: boolean };

// Le richieste non ancora risolte stanno nella conversazione, in ordine: si rispondono dalla pagina web.
let nextId = 1;

export function pendingApprovals(conversation: Conversation): PendingView[] {
  return conversation.pending.map(({ id, request }) => ({
    id,
    agent: request.agentId,
    title: request.title,
    detail: request.detail,
    allowAlways: request.allowAlways,
  }));
}

export function requestApproval(request: ApprovalRequest): Promise<Answer> {
  return new Promise((resolve) => {
    current().pending.push({ id: nextId++, request, resolve });
    emit(request.agentId, "approval", `richiede conferma: ${request.title}`);
  });
}

export function answerApproval(id: number, answer: Answer): boolean {
  const pending = current().pending;
  const index = pending.findIndex((p) => p.id === id);
  if (index < 0) return false;
  const [item] = pending.splice(index, 1);
  if (answer === "always" && !item.request.allowAlways) {
    pending.splice(index, 0, item);
    return false;
  }
  const label = answer === "no" ? "rifiutato" : answer === "always" ? "approvato (sempre)" : "approvato";
  emit(item.request.agentId, "approval", label);
  item.resolve(answer);
  return true;
}

// Chiude le richieste aperte di una conversazione (o di un solo agente) che si ferma: chi aspettava riceve un no.
export function denyAll(conversation: Conversation, agentId?: string): void {
  const stopped = conversation.pending.filter((p) => agentId === undefined || p.request.agentId === agentId);
  conversation.pending = conversation.pending.filter((p) => !stopped.includes(p));
  for (const item of stopped) item.resolve("no");
  stateChanged();
}
