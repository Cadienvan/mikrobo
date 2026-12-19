import * as fs from "node:fs/promises";
import * as path from "node:path";
import { USER_DIR } from "../../user-dir.js";

export const WORKSPACE = process.cwd();

export function resolvePath(target: string): string {
  return path.resolve(WORKSPACE, target);
}

export function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

// Real path (symlinks resolved) even for files that do not exist yet: the first existing ancestor is resolved.
// followFinal=false leaves the last component as is: unlink removes the link itself, not what it points to.
export async function resolveReal(target: string, followFinal: boolean): Promise<string> {
  if (followFinal && (await fs.lstat(target).catch(() => null))) return await fs.realpath(target);
  const parent = path.dirname(target);
  if (parent === target) return target;
  return path.join(await resolveReal(parent, true), path.basename(target));
}

// MIKROBO's own folder holds API keys: no tool reads or changes it, by whatever path (a symlink included).
export async function isUserFolder(target: string, followFinal = true): Promise<boolean> {
  const real = await resolveReal(target, followFinal);
  const root = await resolveReal(USER_DIR, true);
  return real === root || isInside(root, real);
}

export async function assertNotUserFolder(target: string): Promise<void> {
  if (await isUserFolder(target)) throw new Error("That is MIKROBO's own folder (settings, API keys, history): it is not available to tools");
}

// The workspace is the folder the conversation started from: tools must not read or change what is outside it.
// The real path is used, so a symlink inside the workspace pointing outside is caught too.
export async function assertInsideWorkspace(target: string): Promise<string> {
  const root = await fs.realpath(WORKSPACE);
  const real = await resolveReal(target, true);
  if (real !== root && !isInside(root, real)) throw new Error(`"${target}" is outside the workspace`);
  return real;
}
