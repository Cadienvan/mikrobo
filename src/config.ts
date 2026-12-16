import * as fs from "node:fs";
import * as path from "node:path";
import { ROOT_DIR } from "./agents/constants.js";
import { stateChanged } from "./hub.js";

export const TIERS = ["high", "medium", "low"] as const;
export type Tier = (typeof TIERS)[number];

export const EFFORTS = ["off", "low", "medium", "high"] as const;
export type Effort = (typeof EFFORTS)[number];

export type ModelConfig = { model: string; effort?: Effort };
export type TierConfig = { model?: string; effort?: Effort };
// mcpServers passa com'è, senza validarlo (lo fa src/mcp/config.ts): setTierConfig riscrive il file intero e non deve perderlo.
export type Config = { models: Partial<Record<Tier, TierConfig>>; mcpServers?: Record<string, unknown> };

export const CONFIG_FILE = path.join(ROOT_DIR, "mikrobo.config.json");

export const isEffort = (value: unknown): value is Effort => EFFORTS.includes(value as Effort);

// Parametro `think` di Ollama: off spegne il ragionamento, gli altri sono i livelli; undefined lascia il default del modello.
export const toThink = (effort?: Effort): boolean | "low" | "medium" | "high" | undefined =>
  effort === undefined ? undefined : effort === "off" ? false : effort;

// Il valore `null` di effort cancella l'impostazione del tier.
export function setTierConfig(tier: Tier, patch: { model?: string; effort?: Effort | null }, file = CONFIG_FILE): void {
  const config = loadConfig(file);
  const next: TierConfig = { ...config.models[tier] };
  if (patch.model !== undefined) next.model = patch.model;
  if (patch.effort === null) delete next.effort;
  else if (patch.effort !== undefined) next.effort = patch.effort;
  config.models[tier] = next;
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  stateChanged();
}

// Riletto a ogni chiamata: la modifica del file vale subito, senza riavviare.
// Accetta anche il vecchio formato, dove il tier era solo il nome del modello.
export function loadConfig(file = CONFIG_FILE): Config {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    const models: Config["models"] = {};
    for (const tier of TIERS) {
      const entry = parsed.models?.[tier];
      if (typeof entry === "string") models[tier] = { model: entry };
      else if (entry && typeof entry === "object") {
        models[tier] = {
          ...(typeof entry.model === "string" ? { model: entry.model } : {}),
          ...(isEffort(entry.effort) ? { effort: entry.effort } : {}),
        };
      }
    }
    const { mcpServers } = parsed;
    const isObject = mcpServers && typeof mcpServers === "object" && !Array.isArray(mcpServers);
    return { models, ...(isObject ? { mcpServers } : {}) };
  } catch {
    return { models: {} };
  }
}
