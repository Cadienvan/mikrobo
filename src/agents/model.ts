import { Effort, TIERS, Tier, loadConfig, tierPreset } from "../config.js";
import { Conversation, current } from "../conversation.js";
import { stateChanged } from "../hub.js";
import { canonicalRef } from "./catalog.js";

// A tab that has not chosen a model follows the medium tier, as the file stands at that moment.
export function effective(conversation: Conversation, tiers = loadConfig().models): { model: string; effort?: Effort } {
  if (conversation.model) return { model: conversation.model, effort: conversation.effort };
  return { model: tiers.medium?.model ?? "", effort: conversation.effort ?? tiers.medium?.effort };
}

// Model and effort belong to the tab: changing them in one does not touch the others.
export const getModel = (): string => effective(current()).model;
export const setModel = (name: string): void => {
  current().model = canonicalRef(name);
  stateChanged();
};

export const getEffort = (): Effort | undefined => effective(current()).effort;
export const setEffort = (value: Effort | undefined): void => {
  current().effort = value;
  stateChanged();
};

// A tier is a preset: the tab copies its values, later changes to the tier do not reach it.
export function applyTier(tier: Tier, conversation: Conversation = current()): void {
  const preset = tierPreset(loadConfig().models, tier);
  if (preset?.model) conversation.model = preset.model;
  conversation.effort = preset?.effort;
  conversation.chosenTier = tier;
  stateChanged();
}

// Two tiers can have the same values: in that case the one chosen by the user wins.
export function matchingTier(conversation: Conversation, tiers = loadConfig().models): Tier | null {
  const { model, effort } = effective(conversation, tiers);
  const matches = TIERS.filter((t) => tiers[t]?.model === model && tiers[t]?.effort === effort);
  return matches.find((t) => t === conversation.chosenTier) ?? matches[0] ?? null;
}
