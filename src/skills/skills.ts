import * as fs from "node:fs";
import * as path from "node:path";

export const MAX_SKILLS = 50;
export const MAX_DESCRIPTION_CHARS = 200;
export const MAX_BODY_CHARS = 20_000;
export const MAX_SUPPORT_FILES = 40;
const HEAD_BYTES = 8 * 1024; // per l'elenco basta il frontmatter
const BODY_BYTES = MAX_BODY_CHARS * 4 + HEAD_BYTES;
const SUPPORT_DEPTH = 3;
export const TRUNCATED_MARK = "[… troncato]";

export type SkillSource = "installazione" | "progetto";
export type Skill = { name: string; description: string; source: SkillSource; dir: string; file: string };
export type SkillScan = { skills: Skill[]; problems: string[] };

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Cartelle delle skill: installazione/skills e progetto/.mikrobo/skills.
export const installSkillsDir = (installRoot: string): string => path.join(installRoot, "skills");
export const projectSkillsDir = (workspace: string): string => path.join(workspace, ".mikrobo", "skills");

const unquote = (value: string): string => value.replace(/^(["'])(.*)\1$/, "$2");

// Frontmatter minimo: righe `chiave: valore`, e righe indentate che proseguono il valore. Niente YAML completo.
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
    if (!stat.isFile()) return null; // un link simbolico non è una skill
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
    return found; // la cartella non esiste: nessuna skill
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue; // i link simbolici non contano
    const folder = path.join(dir, entry.name);
    const file = path.join(folder, "SKILL.md");
    const head = readHead(file, HEAD_BYTES);
    if (head === null) continue; // una cartella senza SKILL.md non è una skill
    const { meta } = parseFrontmatter(head);
    const where = `${source}/${entry.name}`;
    const name = meta.name?.trim() || entry.name;
    if (!NAME.test(name)) {
      problems.push(`${where}: nome non valido "${name}" (solo minuscole, cifre e trattini)`);
    } else if (!meta.description?.trim()) {
      problems.push(`${where}: manca la description nel frontmatter`);
    } else if (found.has(name)) {
      problems.push(`${where}: nome duplicato "${name}", ignorata`);
    } else {
      found.set(name, { name, description: meta.description.trim(), source, dir: folder, file });
    }
  }
  return found;
}

// A parità di nome vince il progetto. Riletto a ogni chiamata: una skill nuova vale subito.
export function listSkills(installRoot: string, workspace: string): SkillScan {
  const problems: string[] = [];
  const merged = new Map([
    ...scanRoot(installSkillsDir(installRoot), "installazione", problems),
    ...scanRoot(projectSkillsDir(workspace), "progetto", problems),
  ]);
  const skills = [...merged.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (skills.length > MAX_SKILLS) {
    problems.push(`troppe skill (${skills.length}): nel prompt le prime ${MAX_SKILLS}, le altre restano caricabili`);
  }
  return { skills, problems };
}

const oneLine = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

// Nel prompt solo nome e descrizione: il corpo si carica quando serve.
export function skillsPromptSection(skills: Skill[]): string {
  if (!skills.length) return "";
  const list = skills.slice(0, MAX_SKILLS).map((s) => `- ${s.name}: ${oneLine(s.description, MAX_DESCRIPTION_CHARS)}`);
  return [
    "# Skill disponibili",
    "Quando il compito corrisponde alla descrizione di una skill, caricala con skill_load prima di procedere; non inventare skill che non sono in elenco.",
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

export type LoadedSkill = { skill: Skill; body: string; support: string[] };

export function loadSkill(installRoot: string, workspace: string, name: string): LoadedSkill {
  const { skills } = listSkills(installRoot, workspace);
  const skill = skills.find((s) => s.name === name.trim());
  if (!skill) {
    throw new Error(
      skills.length
        ? `Skill sconosciuta: "${name}". Disponibili: ${skills.map((s) => s.name).join(", ")}`
        : `Skill sconosciuta: "${name}". Non ci sono skill disponibili`,
    );
  }
  const raw = readHead(skill.file, BODY_BYTES);
  if (raw === null) throw new Error(`Impossibile leggere la skill "${skill.name}"`);
  let body = parseFrontmatter(raw).body.trim();
  if (body.length > MAX_BODY_CHARS) body = `${body.slice(0, MAX_BODY_CHARS)}\n${TRUNCATED_MARK}`;
  return { skill, body: body || "(la skill non ha istruzioni)", support: supportFiles(skill.dir) };
}
