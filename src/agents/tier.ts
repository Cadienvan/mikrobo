import { Effort, TIERS, Tier, tierPreset, type Config } from "../config.js";
import { modelIssue, type CatalogModel } from "./catalog.js";

export type Resolved = { model: string; effort?: Effort; tier?: Tier; note?: string } | { error: string };

// The sub-agent's model is never named by the main agent: it picks a tier and the user's config says which model that is.
export function resolveTier(catalog: CatalogModel[], tier: string | undefined, tiers: Config["models"], fallback: string): Resolved {
  if (!tier) return { model: fallback };
  if (!TIERS.includes(tier as Tier)) return { error: `Unknown tier: ${tier}. Values: ${TIERS.join(", ")}` };
  const configured = tierPreset(tiers, tier as Tier);
  const base = { effort: configured?.effort, tier: tier as Tier };
  if (!configured?.model) return { ...base, model: fallback };
  const issue = modelIssue(catalog, configured.model);
  if (!issue) return { ...base, model: configured.model };
  return { ...base, model: fallback, note: `the model of tier ${tier}, ${configured.model}, is not usable (${issue}): used the tab's model instead` };
}
