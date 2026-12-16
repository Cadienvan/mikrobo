import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CONFLICT_NOTE, LAYER_NOTE, applyRules, composeSystemPrompt, type RuleFile } from "./rules.js";

const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-apply-")));
const put = (file: string, text: string): string => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const rule = (label: string, text: string): RuleFile => ({ path: `/x/${label}`, label, text, truncated: false });

test("composeSystemPrompt: senza regole restano il prompt e la nota sulle regole di cartella", () => {
  const out = composeSystemPrompt("BASE", []);
  assert.equal(out, `BASE\n\n${LAYER_NOTE}`);
  assert.ok(!out.includes("Regole dell'utente"));
});

test("composeSystemPrompt: con regole, in fondo, installazione prima del progetto", () => {
  const out = composeSystemPrompt("BASE", [rule("installazione", "uno"), rule("progetto", "due")]);
  assert.ok(out.startsWith(`BASE\n\n${LAYER_NOTE}\n\n# Regole dell'utente\n${CONFLICT_NOTE}`));
  assert.ok(out.indexOf("uno") < out.indexOf("due"));
});

test("applyRules: la prima volta antepone le regole, la seconda restituisce il testo com'è", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "regola src");
  const seen = new Set<string>();
  const args = { workspace: ws, installRoot: tempDir(), seen, target: path.join(ws, "src", "x.ts"), text: "CONTENUTO" };

  const first = applyRules(args);
  assert.ok(first.startsWith(CONFLICT_NOTE) && first.includes("[regole: src/MIKROBO.md]\nregola src"));
  assert.ok(first.endsWith("\n\nCONTENUTO"), "le regole vengono prima del contenuto");
  assert.equal(applyRules(args), "CONTENUTO");
});

test("applyRules: ogni insieme è indipendente, quindi un altro agente le rivede", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "regola src");
  const make = (seen: Set<string>) => ({ workspace: ws, installRoot: tempDir(), seen, target: path.join(ws, "src", "x.ts"), text: "T" });
  assert.notEqual(applyRules(make(new Set())), "T");
  assert.notEqual(applyRules(make(new Set())), "T");
});

test("applyRules: una cartella più interna aggiunge solo ciò che manca", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "esterna");
  put(path.join(ws, "src", "a", "MIKROBO.md"), "interna");
  const seen = new Set<string>();
  const base = { workspace: ws, installRoot: tempDir(), seen };
  applyRules({ ...base, target: path.join(ws, "src", "x.ts"), text: "T" });
  const out = applyRules({ ...base, target: path.join(ws, "src", "a", "y.ts"), text: "T" });
  assert.ok(out.includes("interna") && !out.includes("esterna"));
});

test("applyRules: nessuna regola o fuori dal workspace, testo invariato e insieme intatto", () => {
  const ws = tempDir();
  const seen = new Set<string>();
  assert.equal(applyRules({ workspace: ws, installRoot: tempDir(), seen, target: path.join(ws, "x.ts"), text: "T" }), "T");
  assert.equal(applyRules({ workspace: ws, installRoot: tempDir(), seen, target: "/etc/passwd", text: "T" }), "T");
  assert.equal(seen.size, 0);
});

test("applyRules: il file dell'installazione dentro il workspace non si ripete, ma conta come visto", () => {
  const ws = tempDir();
  const installRoot = path.join(ws, "tools", "mikrobo");
  const installFile = put(path.join(installRoot, "MIKROBO.md"), "installazione");
  const seen = new Set<string>();
  const out = applyRules({ workspace: ws, installRoot, seen, target: path.join(installRoot, "x.ts"), text: "T" });
  assert.equal(out, "T");
  assert.ok(seen.has(installFile));
});

test("applyRules: un errore interno non rompe il tool", () => {
  const seen = { has: () => { throw new Error("rotto"); } } as unknown as Set<string>;
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "r");
  assert.equal(applyRules({ workspace: ws, installRoot: ws, seen, target: path.join(ws, "src", "x.ts"), text: "T" }), "T");
});
