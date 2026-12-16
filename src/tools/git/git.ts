import { execFile } from "node:child_process";
import * as path from "node:path";
import { isInside } from "../files/paths.js";

export const MAX_OUTPUT = 20_000;
const TIMEOUT_MS = 15_000;
// Un riferimento git: mai un'opzione (non inizia con "-") e solo caratteri di nomi, intervalli (a..b) e ~ ^ @.
const REF = /^[A-Za-z0-9_][A-Za-z0-9_./~^@{}-]{0,199}$/;

export const checkRef = (ref: string): string => {
  if (!REF.test(ref)) throw new Error(`Riferimento git non valido: "${ref.slice(0, 40)}"`);
  return ref;
};

// Il percorso resta dentro la cartella di lavoro e arriva a git dopo "--", sempre relativo.
export function checkPath(cwd: string, target: string): string {
  const full = path.resolve(cwd, target);
  if (full !== cwd && !isInside(cwd, full)) throw new Error(`"${target}" è fuori dalla cartella di lavoro`);
  return path.relative(cwd, full) || ".";
}

// Solo lettura: niente pager, niente diff o filtri esterni, niente fsmonitor e nessun lock opzionale.
// Un .git/config altrui non deve poter far eseguire comandi (core.fsmonitor, diff.external, textconv).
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
      if (error) return reject(new Error(`git ${args[0]} fallito: ${(stderr || error.message).trim().slice(0, 500)}`));
      const text = stdout.trimEnd();
      resolve(text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n… (output troncato a ${MAX_OUTPUT} caratteri)` : text);
    });
  });
}
