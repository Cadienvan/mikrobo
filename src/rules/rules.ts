import * as fs from "node:fs";
import * as path from "node:path";

// Rule files per folder: the first that exists wins, only one per folder.
export const RULE_FILE_NAMES = ["MIKROBO.md", "AGENTS.md", "CLAUDE.md"] as const;
export const MAX_FILE_CHARS = 8_000;
export const MAX_TOTAL_CHARS = 20_000;
export const TRUNCATED_MARK = "[… truncated]";
export const CONFLICT_NOTE = "On conflict, the most specific rule (the last ones) wins.";

export type RuleFile = {
  path: string; // absolute real path: used to recognise a file already shown
  label: string;
  text: string;
  truncated: boolean;
};

const warned = new Set<string>();
function warnOnce(file: string, err: unknown): void {
  if (warned.has(file)) return;
  warned.add(file);
  console.warn(`Rules: cannot read ${file} (${(err as Error)?.message ?? err}), ignored.`);
}

const toPosix = (p: string): string => p.split(path.sep).join("/");

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

// First existing ancestor resolved through symlinks, then the rest of the path (which does not exist, so has no links).
function realExisting(target: string): string {
  const tail: string[] = [];
  let current = path.resolve(target);
  for (;;) {
    try {
      return path.join(fs.realpathSync(current), ...tail.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(target);
      tail.push(path.basename(current));
      current = parent;
    }
  }
}

function readCapped(file: string, size: number): { text: string; truncated: boolean } {
  const bytes = MAX_FILE_CHARS * 4; // enough for MAX_FILE_CHARS characters even in 4-byte UTF-8
  const fd = fs.openSync(file, "r");
  try {
    const buffer = Buffer.alloc(Math.min(size, bytes));
    const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
    const text = buffer.subarray(0, read).toString("utf-8");
    // At most 4 bytes read per character: if the file was longer, the decoded text still exceeds MAX_FILE_CHARS.
    return text.length > MAX_FILE_CHARS
      ? { text: text.slice(0, MAX_FILE_CHARS) + `\n${TRUNCATED_MARK}`, truncated: true }
      : { text, truncated: false };
  } finally {
    fs.closeSync(fd);
  }
}

// A symlink or a folder with that name does not count as a rule file.
export function ruleFileIn(dir: string, label: string): RuleFile | null {
  for (const name of RULE_FILE_NAMES) {
    const file = path.join(dir, name);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(file);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    try {
      const { text, truncated } = readCapped(file, stat.size);
      return text.trim() ? { path: file, label, text, truncated } : null;
    } catch (err) {
      warnOnce(file, err);
      return null; // a folder has only one rule file: if it is unreadable, do not fall back to the next one
    }
  }
  return null;
}

// Installation, then project. If they coincide, only once.
export function baseRules(installRoot: string, workspace: string): RuleFile[] {
  const install = realExisting(installRoot);
  const project = realExisting(workspace);
  const files = [ruleFileIn(install, "installation")];
  if (install !== project) files.push(ruleFileIn(project, "project"));
  return files.filter((f): f is RuleFile => f !== null);
}

// The folders between the workspace (excluded: it is the project level) and the touched file's folder, outermost to innermost.
export function ancestorRules(workspace: string, target: string): RuleFile[] {
  const root = realExisting(workspace);
  let dir = realExisting(target);
  try {
    if (!fs.statSync(dir).isDirectory()) dir = path.dirname(dir);
  } catch {
    dir = path.dirname(dir); // does not exist yet (write_file): the folder that will contain it counts
  }
  if (!isInside(root, dir)) return [];

  const files: RuleFile[] = [];
  let current = root;
  for (const segment of path.relative(root, dir).split(path.sep)) {
    current = path.join(current, segment);
    const found = ruleFileIn(current, "");
    if (found) files.push({ ...found, label: toPosix(path.relative(root, found.path)) });
  }
  return files;
}

// The budget goes from the most specific: if it is not enough for all, the most general is cut.
export function renderRules(files: RuleFile[], maxChars = MAX_TOTAL_CHARS): string {
  let budget = maxChars;
  const blocks: string[] = [];
  for (const file of [...files].reverse()) {
    if (budget <= 0) break;
    const text = file.text.length > budget ? file.text.slice(0, budget) + `\n${TRUNCATED_MARK}` : file.text;
    budget -= file.text.length;
    blocks.unshift(`[rules: ${file.label}]\n${text}`);
  }
  return blocks.length ? [CONFLICT_NOTE, ...blocks].join("\n\n") : "";
}

export const RULES_TOOL_NOTE = "Folder rules (MIKROBO.md) found along the path are shown before the result the first time.";

export const LAYER_NOTE =
  "A file tool's result may start with a [rules: …] block: those are that folder's rules, and they apply like the ones above.";

// Installation and project rules are part of the system prompt, renewed at every loop step.
export function composeSystemPrompt(base: string, files: RuleFile[], skills = ""): string {
  const rules = renderRules(files);
  return [base, LAYER_NOTE, ...(rules ? [`# User rules\n${rules}`] : []), ...(skills ? [skills] : [])].join("\n\n");
}

export type ApplyRules = {
  workspace: string;
  installRoot: string;
  seen: Set<string>; // rules already shown to this agent: each agent has its own history, hence its own set
  target: string;
  text: string;
};

// Prepend to a tool result the subfolder rules this agent has not seen yet.
// Never an error: if the rules cannot be read, the result stays as is. A file already shown is not shown again if it changes.
export function applyRules({ workspace, installRoot, seen, target, text }: ApplyRules): string {
  try {
    const fresh = ancestorRules(workspace, target).filter((f) => !seen.has(f.path));
    if (!fresh.length) return text;
    // If the installation is inside the workspace its file is already in the prompt: do not repeat it.
    const inPrompt = new Set(baseRules(installRoot, workspace).map((f) => f.path));
    const shown = fresh.filter((f) => !inPrompt.has(f.path));
    for (const f of fresh) seen.add(f.path);
    return shown.length ? `${renderRules(shown)}\n\n${text}` : text;
  } catch {
    return text;
  }
}
