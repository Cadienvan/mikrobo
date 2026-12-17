import { execFile } from "node:child_process";
import * as path from "node:path";
import { isInside } from "../files/paths.js";

export const MAX_OUTPUT = 20_000;
const TIMEOUT_MS = 15_000;
// A git ref: never an option (does not start with "-") and only characters of names, ranges (a..b) and ~ ^ @.
const REF = /^[A-Za-z0-9_][A-Za-z0-9_./~^@{}-]{0,199}$/;

export const checkRef = (ref: string): string => {
  if (!REF.test(ref)) throw new Error(`Invalid git ref: "${ref.slice(0, 40)}"`);
  return ref;
};

// The path stays inside the workspace and reaches git after "--", always relative.
export function checkPath(cwd: string, target: string): string {
  const full = path.resolve(cwd, target);
  if (full !== cwd && !isInside(cwd, full)) throw new Error(`"${target}" is outside the workspace`);
  return path.relative(cwd, full) || ".";
}

// Read-only: no pager, no external diff or filters, no fsmonitor and no optional locks.
// Someone else's .git/config must not be able to run commands (core.fsmonitor, diff.external, textconv).
export function runGit(cwd: string, args: string[], signal?: AbortSignal): Promise<string> {
  const safe = ["--no-pager", "-c", "core.fsmonitor=false", "-c", "core.pager=cat", ...args];
  const env = {
    PATH: process.env.PATH ?? "",
    LANG: "C",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_TERMINAL_PROMPT: "0",
    GIT_PAGER: "cat",
  };
  return new Promise((resolve, reject) => {
    execFile("git", safe, { cwd, env, timeout: TIMEOUT_MS, maxBuffer: 8 * MAX_OUTPUT, signal }, (error, stdout, stderr) => {
      if (error) return reject(new Error(`git ${args[0]} failed: ${(stderr || error.message).trim().slice(0, 500)}`));
      const text = stdout.trimEnd();
      resolve(text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n… (output truncated to ${MAX_OUTPUT} characters)` : text);
    });
  });
}
