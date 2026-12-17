import type { OpenQuestion, PendingApproval, StateMessage, TabInfo } from "./protocol.js";

export type AttentionState = "needs-you" | "working" | "error" | "unread" | "idle";
export type Attention = { state: AttentionState; kind: "approval" | "question" | null; label: string };

export function tabAttention(tab: TabInfo, unread: boolean): Attention {
  if (tab.approvals > 0) return { state: "needs-you", kind: "approval", label: "Needs your approval" };
  if (tab.questions > 0) return { state: "needs-you", kind: "question", label: "Has a question for you" };
  if (tab.busy) return { state: "working", kind: null, label: "Working" };
  if (tab.error) return { state: "error", kind: null, label: `Last turn failed: ${tab.error}` };
  if (unread) return { state: "unread", kind: null, label: "Finished, not read yet" };
  return { state: "idle", kind: null, label: "Idle" };
}

export function nextUnread(prev: TabInfo[], next: TabInfo[], activeTab: string | null, unread: ReadonlySet<string>): Set<string> {
  const wasBusy = new Set(prev.filter((t) => t.busy).map((t) => t.id));
  const out = new Set<string>();
  for (const tab of next) {
    if (tab.id === activeTab) continue;
    if (unread.has(tab.id) || (wasBusy.has(tab.id) && !tab.busy)) out.add(tab.id);
  }
  return out;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function attentionSummary(approvals: number, questions: number): string | null {
  if (!approvals && !questions) return null;
  const parts = [approvals ? plural(approvals, "approval") : "", questions ? plural(questions, "question") : ""].filter(Boolean);
  return `${parts.join(" · ")} waiting`;
}

export const totalPending = (tabs: TabInfo[]) => tabs.reduce((n, t) => n + t.approvals + t.questions, 0);

export function documentTitle(workspace: string, total: number): string {
  const name = workspace.split("/").filter(Boolean).pop() || workspace;
  return `${total > 0 ? `(${total}) ` : ""}${name} · MIKROBO`;
}

export type Alert = { tab: string; agent: string | null; kind: "approval" | "question" };
export type AlertMemory = { seen: Set<string>; counts: Map<string, { approvals: number; questions: number }> };

export const emptyAlertMemory = (): AlertMemory => ({ seen: new Set(), counts: new Map() });

// Only who asks and what kind of request: never the command, the title or the question text.
export function newAlerts(memory: AlertMemory, state: Pick<StateMessage, "tabs" | "pending" | "questions">, activeTab: string | null): { alerts: Alert[]; memory: AlertMemory } {
  const alerts: Alert[] = [];
  const seen = new Set<string>();
  const mine = (list: (PendingApproval | OpenQuestion)[], kind: Alert["kind"]) => {
    for (const item of list) {
      const key = `${activeTab}:${kind}:${item.id}`;
      seen.add(key);
      if (!memory.seen.has(key)) alerts.push({ tab: activeTab ?? "", agent: item.agent, kind });
    }
  };
  mine(state.pending, "approval");
  mine(state.questions, "question");
  const counts = new Map<string, { approvals: number; questions: number }>();
  for (const tab of state.tabs) {
    counts.set(tab.id, { approvals: tab.approvals, questions: tab.questions });
    if (tab.id === activeTab) continue;
    const before = memory.counts.get(tab.id) ?? { approvals: 0, questions: 0 };
    if (tab.approvals > before.approvals) alerts.push({ tab: tab.id, agent: null, kind: "approval" });
    if (tab.questions > before.questions) alerts.push({ tab: tab.id, agent: null, kind: "question" });
  }
  return { alerts, memory: { seen, counts } };
}
