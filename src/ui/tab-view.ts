import { effective, matchingTier } from "../agents/model.js";
import type { Config } from "../config.js";
import type { Conversation } from "../conversation.js";

export function tabView(c: Conversation, tiers: Config["models"]) {
  const { model, effort } = effective(c, tiers);
  return {
    id: c.tabId,
    session: c.sessionId,
    title: c.title,
    busy: c.busy,
    pending: c.pending.length + c.questions.length,
    approvals: c.pending.length,
    questions: c.questions.length,
    error: c.turnError,
    model,
    effort: effort ?? null,
    tier: matchingTier(c, tiers),
    auto: c.autoMode,
  };
}
