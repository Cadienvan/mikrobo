import { current } from "../conversation.js";
import { stateChanged } from "../hub.js";

// Messages typed in the web page: the conversation loop reads them as input, and only then do they enter the session.
export function pushWebInput(text: string): void {
  const conversation = current();
  conversation.webInputs.push(text);
  if (conversation.scheduled) conversation.scheduled.autoDestroy = false;
  stateChanged();
  conversation.wake?.();
}
