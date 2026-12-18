import * as fs from "node:fs";
import * as path from "node:path";

export const MAX_LISTED = 5000;
const MAX_DEPTH = 8;
const IGNORED = new Set(["node_modules", ".git"]);

// The workspace's files as paths relative to it, for the "@" menu: no folders, no node_modules or .git,
// nothing inside the user folder, no symlinks. Breadth first, so a large tree still lists the shallow files.
export function workspaceFiles(workspace: string, userDir: string, limit = MAX_LISTED): string[] {
  const out: string[] = [];
  let level: string[] = [""];
  for (let depth = 0; depth < MAX_DEPTH && level.length && out.length < limit; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(path.join(workspace, dir), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      } catch {
        continue;
      }
      for (const entry of entries) {
        const relative = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (!IGNORED.has(entry.name) && path.join(workspace, relative) !== userDir) next.push(relative);
        } else if (entry.isFile() && out.length < limit) out.push(relative);
      }
    }
    level = next;
  }
  return out.sort((a, b) => a.localeCompare(b));
}

const MENTION = /(?:^|\s)@([^\s@]+)/g;

// The "@path" in a message that name a file or folder of the workspace. Trailing punctuation is not part of the path.
export function mentionedPaths(text: string, workspace: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(MENTION)) {
    const candidates = [match[1], match[1].replace(/[.,;:!?)\]}"']+$/, "")];
    for (const candidate of candidates) {
      const full = path.resolve(workspace, candidate);
      const relative = path.relative(workspace, full);
      if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) continue;
      if (!fs.existsSync(full)) continue;
      if (!found.includes(candidate)) found.push(candidate);
      break;
    }
  }
  return found;
}

// What the model reads after the user's message: the files they pointed at, to read when needed.
export function withMentions(text: string, workspace: string): string {
  const paths = mentionedPaths(text, workspace);
  if (!paths.length) return text;
  return `${text}\n\n[The user referenced these workspace paths with @: ${paths.join(", ")}. Read them (read_file, list_files) when the task needs them, or pass them on to the sub-agents.]`;
}
