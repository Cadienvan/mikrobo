import * as path from "node:path";
import { fileURLToPath } from "node:url";

export const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "data");
export const MAIN_AGENT_ID = "main";
export const POLL_INTERVAL_MS = 1000;
export const ROOT_DIR = path.join(DATA_DIR, "..");
export const DEFAULT_MODEL = process.env.OLLAMA_MODEL || "gemma4:e2b-mlx"; // Cambia in base alla tua RAM
export const NUM_CTX = 131072;
