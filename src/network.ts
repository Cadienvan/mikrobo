import { stateChanged } from "./hub.js";

// Vale per il processo in corso: ogni avvio riparte con la rete negata.
let on = false;

export const isNetworkOn = (): boolean => on;
export const setNetwork = (value: boolean): void => {
  on = value;
  stateChanged();
};
