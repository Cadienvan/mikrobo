import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// Everything MIKROBO keeps for the user lives here, outside the clone: config (with API keys), sessions, schedules,
// analytics, and the user's own rules and skills. MIKROBO_HOME moves it.
export const USER_DIR = path.resolve(process.env.MIKROBO_HOME || path.join(os.homedir(), ".mikrobo"));
export const DATA_DIR = path.join(USER_DIR, "data");
export const CONFIG_FILE = path.join(USER_DIR, "config.json");

// The folder holds API keys and conversations: only its owner gets in. Created before anything writes into it.
export function ensureUserDir(userDir = USER_DIR): void {
  fs.mkdirSync(path.join(userDir, "data"), { recursive: true, mode: 0o700 });
  fs.chmodSync(userDir, 0o700);
}
