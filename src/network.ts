import { stateChanged } from "./hub.js";

// Applies to the running process: every start begins with the network denied.
let on = false;

export const isNetworkOn = (): boolean => on;
export const setNetwork = (value: boolean): void => {
  on = value;
  stateChanged();
};
