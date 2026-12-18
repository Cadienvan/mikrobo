import { Effort, TIERS, Tier, loadConfig } from "../config.js";
import { Conversation, current } from "../conversation.js";
import { stateChanged } from "../hub.js";
import { canonicalRef } from "./catalog.js";

// Model and effort belong to the tab: changing them in one does not touch the others.
export const getModel = (): string => current().model;
export const setModel = (name: string): void => {
  current().model = canonicalRef(name);
  stateChanged();
};

export const getEffort = (): Effort | undefined => current().effort;
export const setEffort = (value: Effort | undefined): void => {
  current().effort = value;
  stateChanged();
};

// A tier is a preset: the tab copies its values, later changes to the tier do not reach it.
export function applyTier(tier: Tier): void {
  const conversation = current();
  const preset = loadConfig().models[tier];
  if (preset?.model) conversation.model = preset.model;
  conversation.effort = preset?.effort;
  conversation.chosenTier = tier;
  stateChanged();
}

// Two tiers can have the same values: in that case the one chosen by the user wins.
export function matchingTier({ model, effort, chosenTier }: Conversation, tiers = loadConfig().models): Tier | null {
  const matches = TIERS.filter((t) => tiers[t]?.model === model && tiers[t]?.effort === effort);
  return matches.find((t) => t === chosenTier) ?? matches[0] ?? null;
}
