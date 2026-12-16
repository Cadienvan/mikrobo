import { current } from "../conversation.js";
import { stateChanged } from "../hub.js";

// Messaggi scritti nella pagina web: il loop della conversazione li legge come input, e solo allora entrano nella sessione.
export function pushWebInput(text: string): void {
  const conversation = current();
  conversation.webInputs.push(text);
  if (conversation.scheduled) conversation.scheduled.autoDestroy = false;
  stateChanged();
  conversation.wake?.();
}
