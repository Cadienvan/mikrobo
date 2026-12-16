import { Effort, TIERS, Tier, loadConfig } from "../config.js";
import { Conversation, current } from "../conversation.js";
import { stateChanged } from "../hub.js";

// Modello ed effort sono della tab: cambiarli in una non tocca le altre.
export const getModel = (): string => current().model;
export const setModel = (name: string): void => {
  current().model = name;
  stateChanged();
};

export const getEffort = (): Effort | undefined => current().effort;
export const setEffort = (value: Effort | undefined): void => {
  current().effort = value;
  stateChanged();
};

// Il tier è un preset: la tab ne copia i valori, le modifiche successive al tier non la raggiungono.
export function applyTier(tier: Tier): void {
  const conversation = current();
  const preset = loadConfig().models[tier];
  if (preset?.model) conversation.model = preset.model;
  conversation.effort = preset?.effort;
  conversation.chosenTier = tier;
  stateChanged();
}

// Due tier possono avere gli stessi valori: in quel caso vince quello scelto dall'utente.
export function matchingTier({ model, effort, chosenTier }: Conversation, tiers = loadConfig().models): Tier | null {
  const matches = TIERS.filter((t) => tiers[t]?.model === model && tiers[t]?.effort === effort);
  return matches.find((t) => t === chosenTier) ?? matches[0] ?? null;
}
