import type { ActivityEvent } from "./agents/activity.js";
import type { Conversation } from "./conversation.js";

export type Update =
  | { type: "event"; conversation: Conversation; event: ActivityEvent }
  | { type: "delta"; conversation: Conversation; agent: string; text: string; reasoning?: true }
  | { type: "session"; conversation: Conversation }
  | { type: "state" };

const listeners = new Set<(update: Update) => void>();

export function subscribe(listener: (update: Update) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publish(update: Update): void {
  for (const listener of [...listeners]) listener(update);
}

export const stateChanged = (): void => publish({ type: "state" });
