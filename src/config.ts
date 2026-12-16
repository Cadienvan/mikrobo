import * as fs from "node:fs";
import * as path from "node:path";
import { ROOT_DIR } from "./agents/constants.js";

export const TIERS = ["high", "medium", "low"] as const;
export type Tier = (typeof TIERS)[number];

export type Config = { models: Partial<Record<Tier, string>> };

const CONFIG_FILE = path.join(ROOT_DIR, "mikrobo.config.json");

export function setTierModel(tier: Tier, model: string): void {
  const config = loadConfig();
  config.models[tier] = model;
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2) + "\n");
}

// Riletto a ogni chiamata: la modifica del file vale subito, senza riavviare.
export function loadConfig(): Config {
  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
    return { models: parsed.models ?? {} };
  } catch {
    return { models: {} };
  }
}
