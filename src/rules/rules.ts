import * as fs from "node:fs";
import * as path from "node:path";

// File di regole per cartella: il primo che esiste vince, uno solo per cartella.
export const RULE_FILE_NAMES = ["MIKROBO.md", "AGENTS.md", "CLAUDE.md"] as const;
export const MAX_FILE_CHARS = 8_000;
export const MAX_TOTAL_CHARS = 20_000;
export const TRUNCATED_MARK = "[… troncato]";
export const CONFLICT_NOTE = "In caso di conflitto vale la regola più specifica (le ultime).";

export type RuleFile = {
  path: string; // percorso reale assoluto: serve a riconoscere un file già mostrato
  label: string;
  text: string;
  truncated: boolean;
};

const warned = new Set<string>();
function warnOnce(file: string, err: unknown): void {
  if (warned.has(file)) return;
  warned.add(file);
  console.warn(`Regole: impossibile leggere ${file} (${(err as Error)?.message ?? err}), ignorato.`);
}

const toPosix = (p: string): string => p.split(path.sep).join("/");

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

// Primo antenato esistente risolto con i symlink, poi il resto del percorso (che non esiste, quindi senza link).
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
  const bytes = MAX_FILE_CHARS * 4; // abbastanza per MAX_FILE_CHARS caratteri anche in UTF-8 a 4 byte
  const fd = fs.openSync(file, "r");
  try {
    const buffer = Buffer.alloc(Math.min(size, bytes));
    const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
    const text = buffer.subarray(0, read).toString("utf-8");
    // Letti al più 4 byte per carattere: se il file era più lungo, il testo decodificato supera comunque MAX_FILE_CHARS.
    return text.length > MAX_FILE_CHARS
      ? { text: text.slice(0, MAX_FILE_CHARS) + `\n${TRUNCATED_MARK}`, truncated: true }
      : { text, truncated: false };
  } finally {
    fs.closeSync(fd);
  }
}

// Un link simbolico o una cartella con quel nome non contano come file di regole.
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
      return null; // una cartella ha un solo file di regole: se è illeggibile non si ripiega sul successivo
    }
  }
  return null;
}

// Installazione poi progetto. Se coincidono, una volta sola.
export function baseRules(installRoot: string, workspace: string): RuleFile[] {
  const install = realExisting(installRoot);
  const project = realExisting(workspace);
  const files = [ruleFileIn(install, "installazione")];
  if (install !== project) files.push(ruleFileIn(project, "progetto"));
  return files.filter((f): f is RuleFile => f !== null);
}

// Le cartelle tra il workspace (escluso: è il livello progetto) e quella del file toccato, dalla più esterna alla più interna.
export function ancestorRules(workspace: string, target: string): RuleFile[] {
  const root = realExisting(workspace);
  let dir = realExisting(target);
  try {
    if (!fs.statSync(dir).isDirectory()) dir = path.dirname(dir);
  } catch {
    dir = path.dirname(dir); // non esiste ancora (write_file): vale la cartella che lo conterrà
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

// Il budget va dal più specifico: se non basta per tutti, si taglia il più generale.
export function renderRules(files: RuleFile[], maxChars = MAX_TOTAL_CHARS): string {
  let budget = maxChars;
  const blocks: string[] = [];
  for (const file of [...files].reverse()) {
    if (budget <= 0) break;
    const text = file.text.length > budget ? file.text.slice(0, budget) + `\n${TRUNCATED_MARK}` : file.text;
    budget -= file.text.length;
    blocks.unshift(`[regole: ${file.label}]\n${text}`);
  }
  return blocks.length ? [CONFLICT_NOTE, ...blocks].join("\n\n") : "";
}

export const RULES_TOOL_NOTE = "Folder rules (MIKROBO.md) found along the path are shown before the result the first time.";

export const LAYER_NOTE =
  "Il risultato di un tool su file può iniziare con un blocco [regole: …]: sono le regole di quella cartella, e valgono come quelle sopra.";

// Le regole di installazione e progetto fanno parte del prompt di sistema, rinnovato a ogni passo del loop.
export function composeSystemPrompt(base: string, files: RuleFile[], skills = ""): string {
  const rules = renderRules(files);
  return [base, LAYER_NOTE, ...(rules ? [`# Regole dell'utente\n${rules}`] : []), ...(skills ? [skills] : [])].join("\n\n");
}

export type ApplyRules = {
  workspace: string;
  installRoot: string;
  seen: Set<string>; // regole già mostrate a questo agente: ogni agente ha la sua cronologia, quindi il suo insieme
  target: string;
  text: string;
};

// Anteponi al risultato di un tool le regole delle sottocartelle che questo agente non ha ancora visto.
// Mai un errore: se le regole non si leggono, il risultato resta com'è. Un file già mostrato non si ripropone se cambia.
export function applyRules({ workspace, installRoot, seen, target, text }: ApplyRules): string {
  try {
    const fresh = ancestorRules(workspace, target).filter((f) => !seen.has(f.path));
    if (!fresh.length) return text;
    // Se l'installazione sta dentro il workspace il suo file è già nel prompt: non va ripetuto.
    const inPrompt = new Set(baseRules(installRoot, workspace).map((f) => f.path));
    const shown = fresh.filter((f) => !inPrompt.has(f.path));
    for (const f of fresh) seen.add(f.path);
    return shown.length ? `${renderRules(shown)}\n\n${text}` : text;
  } catch {
    return text;
  }
}
