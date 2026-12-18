import * as fs from "node:fs";
import * as path from "node:path";

export const MAX_SKILLS = 50;
export const MAX_DESCRIPTION_CHARS = 200;
export const MAX_BODY_CHARS = 20_000;
export const MAX_SUPPORT_FILES = 40;
const HEAD_BYTES = 8 * 1024; // the frontmatter is enough for the list
const BODY_BYTES = MAX_BODY_CHARS * 4 + HEAD_BYTES;
const SUPPORT_DEPTH = 3;
export const TRUNCATED_MARK = "[… truncated]";

export type SkillSource = "user" | "project";
export type Skill = { name: string; description: string; source: SkillSource; dir: string; file: string };
export type SkillScan = { skills: Skill[]; problems: string[] };

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Skill folders: <user folder>/skills and <project>/.mikrobo/skills.
export const userSkillsDir = (userRoot: string): string => path.join(userRoot, "skills");
export const projectSkillsDir = (workspace: string): string => path.join(workspace, ".mikrobo", "skills");

const unquote = (value: string): string => value.replace(/^(["'])(.*)\1$/, "$2");

// Minimal frontmatter: `key: value` lines, and indented lines that continue the value. No full YAML.
export function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const match = text.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!match) return { meta: {}, body: text };

  const meta: Record<string, string> = {};
  let key: string | null = null;
  for (const line of match[1].split("\n")) {
    const entry = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (entry && !/^\s/.test(line)) {
      key = entry[1];
      meta[key] = /^[>|][+-]?$/.test(entry[2].trim()) ? "" : unquote(entry[2].trim());
    } else if (key && /^\s+\S/.test(line)) {
      meta[key] = `${meta[key]} ${line.trim()}`.trim();
    }
  }
  return { meta, body: text.slice(match[0].length) };
}

function readHead(file: string, maxBytes: number): string | null {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) return null; // a symlink is not a skill
    const fd = fs.openSync(file, "r");
    try {
      const buffer = Buffer.alloc(Math.min(stat.size, maxBytes));
      const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
      return buffer.subarray(0, read).toString("utf-8");
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

function scanRoot(dir: string, source: SkillSource, problems: string[]): Map<string, Skill> {
  const found = new Map<string, Skill>();
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return found; // the folder does not exist: no skills
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue; // symlinks do not count
    const folder = path.join(dir, entry.name);
    const file = path.join(folder, "SKILL.md");
    const head = readHead(file, HEAD_BYTES);
    if (head === null) continue; // a folder without SKILL.md is not a skill
    const { meta } = parseFrontmatter(head);
    const where = `${source}/${entry.name}`;
    const name = meta.name?.trim() || entry.name;
    if (!NAME.test(name)) {
      problems.push(`${where}: invalid name "${name}" (lowercase letters, digits and hyphens only)`);
    } else if (!meta.description?.trim()) {
      problems.push(`${where}: missing description in the frontmatter`);
    } else if (found.has(name)) {
      problems.push(`${where}: duplicate name "${name}", ignored`);
    } else {
      found.set(name, { name, description: meta.description.trim(), source, dir: folder, file });
    }
  }
  return found;
}

// On a name clash the project wins. Reread on every call: a new skill applies immediately.
export function listSkills(userRoot: string, workspace: string): SkillScan {
  const problems: string[] = [];
  const merged = new Map([
    ...scanRoot(userSkillsDir(userRoot), "user", problems),
    ...scanRoot(projectSkillsDir(workspace), "project", problems),
  ]);
  const skills = [...merged.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (skills.length > MAX_SKILLS) {
    problems.push(`too many skills (${skills.length}): the first ${MAX_SKILLS} go in the prompt, the others can still be loaded`);
  }
  return { skills, problems };
}

const oneLine = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

// Only name and description in the prompt: the body is loaded when needed.
export function skillsPromptSection(skills: Skill[]): string {
  if (!skills.length) return "";
  const list = skills.slice(0, MAX_SKILLS).map((s) => `- ${s.name}: ${oneLine(s.description, MAX_DESCRIPTION_CHARS)}`);
  return [
    "# Available skills",
    "When the task matches a skill's description, load it with skill_load before proceeding; do not invent skills that are not listed.",
    ...list,
  ].join("\n");
}

function supportFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= MAX_SUPPORT_FILES) return;
      const full = path.join(dir, entry.name);
      const relative = path.relative(root, full).split(path.sep).join("/");
      if (entry.isFile() && relative !== "SKILL.md") out.push(relative);
      else if (entry.isDirectory() && depth < SUPPORT_DEPTH) walk(full, depth + 1);
    }
  };
  walk(root, 1);
  return out;
}

export const MAX_NAME_CHARS = 64;

// Writes <root>/<name>/SKILL.md in the format the loader reads. It never replaces a skill: that is a decision for the user.
export function createSkill(root: string, input: { name: string; description: string; instructions: string }): string {
  const name = input.name.trim();
  const description = input.description.replace(/\s+/g, " ").trim();
  const instructions = input.instructions.trim();
  if (!NAME.test(name) || name.length > MAX_NAME_CHARS) throw new Error(`Invalid skill name "${name}": lowercase letters, digits and hyphens, up to ${MAX_NAME_CHARS} characters`);
  if (!description) throw new Error("The skill needs a description: one line that says when to use it");
  if (description.length > MAX_DESCRIPTION_CHARS) throw new Error(`The description is ${description.length} characters: up to ${MAX_DESCRIPTION_CHARS}, it is what the list in the prompt shows`);
  if (!instructions) throw new Error("The skill needs instructions");
  if (instructions.length > MAX_BODY_CHARS) throw new Error(`The instructions are ${instructions.length} characters: up to ${MAX_BODY_CHARS}. Keep the essentials in the skill`);

  const folder = path.join(root, name);
  if (fs.existsSync(folder)) throw new Error(`The skill "${name}" already exists in ${root}: pick another name`);
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "SKILL.md");
  fs.writeFileSync(file, `---\nname: ${name}\ndescription: "${description}"\n---\n\n${instructions}\n`);
  return file;
}

export type LoadedSkill = { skill: Skill; body: string; support: string[] };

export function loadSkill(userRoot: string, workspace: string, name: string): LoadedSkill {
  const { skills } = listSkills(userRoot, workspace);
  const skill = skills.find((s) => s.name === name.trim());
  if (!skill) {
    throw new Error(
      skills.length
        ? `Unknown skill: "${name}". Available: ${skills.map((s) => s.name).join(", ")}`
        : `Unknown skill: "${name}". No skills are available`,
    );
  }
  const raw = readHead(skill.file, BODY_BYTES);
  if (raw === null) throw new Error(`Cannot read skill "${skill.name}"`);
  let body = parseFrontmatter(raw).body.trim();
  if (body.length > MAX_BODY_CHARS) body = `${body.slice(0, MAX_BODY_CHARS)}\n${TRUNCATED_MARK}`;
  return { skill, body: body || "(the skill has no instructions)", support: supportFiles(skill.dir) };
}
