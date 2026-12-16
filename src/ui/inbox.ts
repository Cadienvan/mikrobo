import { emit } from "../agents/activity.js";
import { MAIN_AGENT_ID } from "../agents/constants.js";

// Messaggi scritti nella pagina web: il loop principale li legge come se fossero input da terminale.
const queue: string[] = [];
let listener: (() => void) | null = null;

export function pushWebInput(text: string): void {
  queue.push(text);
  emit(MAIN_AGENT_ID, "user", text, undefined, "web");
  listener?.();
}

export const takeWebInput = (): string | undefined => queue.shift();

export function onWebInput(fn: (() => void) | null): void {
  listener = fn;
}
