import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveTier } from "./tier.js";

const catalog = [{ name: "ollama/big", provider: "ollama" }, { name: "ollama/plain", provider: "ollama", issue: "no tools" }];
const tiers = { medium: { model: "ollama/big", effort: "medium" as const }, low: { model: "ollama/plain", effort: "off" as const }, high: { model: "ollama/missing" } };

test("a sub-agent without a tier uses the current model", () => {
  assert.deepEqual(resolveTier(catalog, undefined, tiers, "ollama/current"), { model: "ollama/current" });
});

test("a tier gives the model and the effort the user configured for it, and a tier that is not set gives medium's", () => {
  assert.deepEqual(resolveTier(catalog, "medium", tiers, "ollama/current"), { model: "ollama/big", effort: "medium", tier: "medium" });
  const onlyMedium = { medium: tiers.medium };
  assert.deepEqual(resolveTier(catalog, "high", onlyMedium, "ollama/current"), { model: "ollama/big", effort: "medium", tier: "high" });
});

test("a tier whose model cannot be used falls back to the current model and says why", () => {
  for (const tier of ["low", "high"]) {
    const result = resolveTier(catalog, tier, tiers, "ollama/current");
    assert.ok("model" in result);
    assert.equal(result.model, "ollama/current");
    assert.match(result.note!, new RegExp(`tier ${tier}, ollama/(plain|missing), is not usable \\((no tools|not installed)\\)`));
  }
});

test("a tier that does not exist is an error that lists the real ones, and a model name is not a tier", () => {
  assert.deepEqual(resolveTier(catalog, "mistral/large", tiers, "ollama/current"), { error: "Unknown tier: mistral/large. Values: high, medium, low" });
});
