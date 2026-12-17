import * as fs from "node:fs/promises";
import * as path from "node:path";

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
