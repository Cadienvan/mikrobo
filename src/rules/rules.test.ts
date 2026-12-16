import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  CONFLICT_NOTE,
  MAX_FILE_CHARS,
  TRUNCATED_MARK,
  ancestorRules,
  baseRules,
  renderRules,
  ruleFileIn,
  type RuleFile,
} from "./rules.js";

// realpath: su alcuni sistemi la cartella temporanea è essa stessa un link (es. /var su macOS).
const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-rules-")));
const put = (file: string, text: string): string => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const file = (over: Partial<RuleFile>): RuleFile => ({ path: "/x/MIKROBO.md", label: "x", text: "t", truncated: false, ...over });

test("ruleFileIn: ordine di ripiego MIKROBO.md, AGENTS.md, CLAUDE.md", () => {
  const dir = tempDir();
  put(path.join(dir, "CLAUDE.md"), "c");
  assert.equal(ruleFileIn(dir, "l")?.text, "c");
  put(path.join(dir, "AGENTS.md"), "a");
  assert.equal(ruleFileIn(dir, "l")?.text, "a");
  put(path.join(dir, "MIKROBO.md"), "m");
  assert.equal(ruleFileIn(dir, "l")?.text, "m");
});

test("ruleFileIn: un solo file per cartella, mai due", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "m");
  put(path.join(dir, "AGENTS.md"), "a");
  const found = ruleFileIn(dir, "l")!;
  assert.equal(found.text, "m");
  assert.ok(!found.text.includes("a"));
});

test("ruleFileIn: cartella senza file, file vuoto o solo spazi", () => {
  const dir = tempDir();
  assert.equal(ruleFileIn(dir, "l"), null);
  put(path.join(dir, "MIKROBO.md"), "  \n\n");
  assert.equal(ruleFileIn(dir, "l"), null);
});

test("ruleFileIn: un symlink o una cartella con quel nome non contano, si ripiega sul successivo", () => {
  const dir = tempDir();
  const outside = put(path.join(tempDir(), "altro.md"), "fuori");
  fs.symlinkSync(outside, path.join(dir, "MIKROBO.md"));
  assert.equal(ruleFileIn(dir, "l"), null);
  put(path.join(dir, "AGENTS.md"), "a");
  assert.equal(ruleFileIn(dir, "l")?.text, "a");

  const other = tempDir();
  fs.mkdirSync(path.join(other, "MIKROBO.md"));
  assert.equal(ruleFileIn(other, "l"), null);
});

test("ruleFileIn: un file lungo viene troncato con il segnale", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "a".repeat(MAX_FILE_CHARS + 500));
  const found = ruleFileIn(dir, "l")!;
  assert.equal(found.truncated, true);
  assert.equal(found.text, "a".repeat(MAX_FILE_CHARS) + `\n${TRUNCATED_MARK}`);
});

test("ruleFileIn: un file al limite esatto non è troncato", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "a".repeat(MAX_FILE_CHARS));
  const found = ruleFileIn(dir, "l")!;
  assert.equal(found.truncated, false);
  assert.equal(found.text.length, MAX_FILE_CHARS);
});

test("ruleFileIn: un file enorme si legge solo in parte", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "é".repeat(MAX_FILE_CHARS * 3)); // più byte che caratteri
  const found = ruleFileIn(dir, "l")!;
  assert.equal(found.truncated, true);
  assert.equal(found.text, "é".repeat(MAX_FILE_CHARS) + `\n${TRUNCATED_MARK}`);
});

test("baseRules: installazione prima del progetto, con le etichette", () => {
  const install = tempDir();
  const project = tempDir();
  put(path.join(install, "MIKROBO.md"), "regola installazione");
  put(path.join(project, "AGENTS.md"), "regola progetto");
  const files = baseRules(install, project);
  assert.deepEqual(files.map((f) => [f.label, f.text]), [
    ["installazione", "regola installazione"],
    ["progetto", "regola progetto"],
  ]);
});

test("baseRules: radici coincidenti caricano il file una volta sola", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "una");
  assert.equal(baseRules(dir, dir).length, 1);
  const link = path.join(tempDir(), "link");
  fs.symlinkSync(dir, link);
  assert.equal(baseRules(dir, link).length, 1, "stessa cartella raggiunta via symlink");
});

test("baseRules: un livello mancante non toglie l'altro", () => {
  const install = tempDir();
  const project = tempDir();
  put(path.join(project, "MIKROBO.md"), "p");
  assert.deepEqual(baseRules(install, project).map((f) => f.label), ["progetto"]);
  assert.deepEqual(baseRules(install, install).length, 0);
});

test("ancestorRules: dalla più esterna alla più interna, escluso il workspace", () => {
  const ws = tempDir();
  put(path.join(ws, "MIKROBO.md"), "progetto"); // livello 2, non va ripetuto
  put(path.join(ws, "src", "MIKROBO.md"), "src");
  put(path.join(ws, "src", "a", "b", "MIKROBO.md"), "b"); // src/a senza file in mezzo
  const files = ancestorRules(ws, path.join(ws, "src", "a", "b", "x.ts"));
  assert.deepEqual(files.map((f) => [f.label, f.text]), [
    ["src/MIKROBO.md", "src"],
    ["src/a/b/MIKROBO.md", "b"],
  ]);
});

test("ancestorRules: l'etichetta usa il nome del file davvero trovato", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "AGENTS.md"), "a");
  assert.deepEqual(ancestorRules(ws, path.join(ws, "src", "x.ts")).map((f) => f.label), ["src/AGENTS.md"]);
});

test("ancestorRules: bersaglio nel workspace stesso, o cartella, o file inesistente", () => {
  const ws = tempDir();
  put(path.join(ws, "MIKROBO.md"), "progetto");
  put(path.join(ws, "src", "MIKROBO.md"), "src");
  assert.deepEqual(ancestorRules(ws, path.join(ws, "x.ts")), []);
  assert.deepEqual(ancestorRules(ws, ws), []);
  assert.equal(ancestorRules(ws, path.join(ws, "src")).length, 1, "una cartella vale come sé stessa");
  assert.equal(ancestorRules(ws, path.join(ws, "src", "nuovo", "x.ts")).length, 1, "file e cartelle non ancora creati");
});

test("ancestorRules: un bersaglio fuori dal workspace non restituisce nulla", () => {
  const ws = tempDir();
  const outside = tempDir();
  put(path.join(outside, "MIKROBO.md"), "fuori");
  assert.deepEqual(ancestorRules(ws, path.join(outside, "x.ts")), []);
  assert.deepEqual(ancestorRules(ws, path.join(ws, "..", path.basename(outside), "x.ts")), []);
});

test("ancestorRules: un symlink non porta regole da fuori", () => {
  const ws = tempDir();
  const outside = tempDir();
  put(path.join(outside, "MIKROBO.md"), "fuori");
  fs.symlinkSync(outside, path.join(ws, "link"));
  assert.deepEqual(ancestorRules(ws, path.join(ws, "link", "x.ts")), []);
});

test("ancestorRules: un symlink interno al workspace è seguito e le regole sono quelle reali", () => {
  const ws = tempDir();
  put(path.join(ws, "vero", "MIKROBO.md"), "reale");
  fs.symlinkSync(path.join(ws, "vero"), path.join(ws, "alias"));
  const files = ancestorRules(ws, path.join(ws, "alias", "x.ts"));
  assert.deepEqual(files.map((f) => f.label), ["vero/MIKROBO.md"]);
  assert.equal(files[0].path, path.join(ws, "vero", "MIKROBO.md"));
});

test("ancestorRules: il workspace dato via symlink funziona uguale", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "src");
  const link = path.join(tempDir(), "ws-link");
  fs.symlinkSync(ws, link);
  assert.equal(ancestorRules(link, path.join(link, "src", "x.ts")).length, 1);
});

test("renderRules: nessun file, nessun testo", () => {
  assert.equal(renderRules([]), "");
});

test("renderRules: nota di conflitto una volta sola, blocchi nell'ordine dato", () => {
  const out = renderRules([file({ label: "installazione", text: "uno" }), file({ label: "progetto", text: "due" })]);
  assert.equal(out, `${CONFLICT_NOTE}\n\n[regole: installazione]\nuno\n\n[regole: progetto]\ndue`);
  assert.equal(out.split(CONFLICT_NOTE).length, 2);
});

test("renderRules: sopra il tetto si taglia il più generale e si tiene il più specifico", () => {
  const out = renderRules(
    [file({ label: "generale", text: "g".repeat(100) }), file({ label: "specifico", text: "s".repeat(60) })],
    120,
  );
  assert.ok(out.includes("s".repeat(60)), "il più specifico è intero");
  assert.ok(out.includes("g".repeat(60) + `\n${TRUNCATED_MARK}`), "il generale prende ciò che resta");
  assert.ok(!out.includes("g".repeat(61)));
});

test("renderRules: se il budget finisce, i più generali non compaiono", () => {
  const out = renderRules(
    [file({ label: "generale", text: "g" }), file({ label: "specifico", text: "s".repeat(50) })],
    50,
  );
  assert.ok(out.includes("[regole: specifico]"));
  assert.ok(!out.includes("[regole: generale]"));
});

// Da root i permessi non bloccano la lettura: il test vale solo con un utente normale.
test("ruleFileIn: un file illeggibile si ignora e non si ripiega sul successivo", { skip: process.getuid?.() === 0 }, () => {
  const dir = tempDir();
  const unreadable = put(path.join(dir, "MIKROBO.md"), "m");
  put(path.join(dir, "AGENTS.md"), "a");
  fs.chmodSync(unreadable, 0o000);
  const warn = console.warn;
  const messages: string[] = [];
  console.warn = (m: string) => void messages.push(m);
  try {
    assert.equal(ruleFileIn(dir, "l"), null);
    assert.equal(ruleFileIn(dir, "l"), null);
  } finally {
    console.warn = warn;
    fs.chmodSync(unreadable, 0o644);
  }
  assert.equal(messages.length, 1, "l'avviso compare una volta sola");
});
