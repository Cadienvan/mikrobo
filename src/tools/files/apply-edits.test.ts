import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { applyEdits } from "./apply-edits.js";

test("applyEdits: una modifica, come edit_file di sempre", () => {
  assert.equal(applyEdits("a b c", ["b"], ["X"], "f"), "a X c");
});

test("applyEdits: più modifiche in ordine, ognuna sul testo già modificato", () => {
  assert.equal(applyEdits("x", ["x", "y"], ["y", "z"], "f"), "z");
  assert.equal(applyEdits("uno due", ["uno", "due"], ["1", "2"], "f"), "1 2");
  // dopo la prima il testo ha due "due": la seconda è ambigua e il risultato non si applica
  assert.throws(() => applyEdits("uno due", ["uno", "due"], ["due", "x"], "f"), /più volte.*modifica 2 di 2/);
});

test("applyEdits: tutto o niente (l'errore indica quale modifica)", () => {
  assert.throws(() => applyEdits("a b", ["a", "zzz"], ["1", "2"], "f"), /non trovato in "f" \(modifica 2 di 2\)/);
  assert.throws(() => applyEdits("a a", ["a"], ["1"], "f"), /compare più volte in "f": aggiungi/);
});

test("applyEdits: liste di lunghezza diversa, vuote o con old vuoto", () => {
  assert.throws(() => applyEdits("a", ["a"], [], "f"), /stesso numero/);
  assert.throws(() => applyEdits("a", ["a"], ["1", "2"], "f"), /stesso numero/);
  assert.throws(() => applyEdits("a", [], [], "f"), /Nessuna modifica/);
  assert.throws(() => applyEdits("a", ["a", ""], ["1", "2"], "f"), /old_text vuoto \(modifica 2 di 2\)/);
});

// Il workspace si fissa all'import di paths.ts: si cambia cartella prima di caricare il tool.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-edit-")));
process.chdir(ws);
const files = (await import("./index.js")).default;
const { Conversation, runIn } = await import("../../conversation.js");
const edit = (args: Record<string, unknown>) =>
  runIn(new Conversation("s-edit"), () => files.edit_file.exec(args, { agentId: "main", signal: new AbortController().signal }));

test("edit_file: più modifiche nello stesso file, e nulla se una fallisce", async () => {
  const file = path.join(ws, "a.txt");
  fs.writeFileSync(file, "alfa\nbeta\ngamma\n");
  const out = await edit({ path: "a.txt", old_texts: ["alfa", "gamma"], new_texts: ["A", "G"] });
  assert.match(out, /modificato \(2 modifiche\)/);
  assert.equal(fs.readFileSync(file, "utf-8"), "A\nbeta\nG\n");
  await assert.rejects(edit({ path: "a.txt", old_texts: ["A", "nope"], new_texts: ["1", "2"] }), /modifica 2 di 2/);
  assert.equal(fs.readFileSync(file, "utf-8"), "A\nbeta\nG\n", "file intatto");
});

test("edit_file: non si mescolano le due forme e new_text serve", async () => {
  fs.writeFileSync(path.join(ws, "b.txt"), "x");
  await assert.rejects(edit({ path: "b.txt", old_text: "x", new_text: "y", old_texts: ["x"], new_texts: ["z"] }), /non entrambi/);
  await assert.rejects(edit({ path: "b.txt", old_text: "x" }), /new_text mancante/);
  await assert.rejects(edit({ path: "b.txt", old_texts: ["x"] }), /stesso numero/);
  assert.equal(fs.readFileSync(path.join(ws, "b.txt"), "utf-8"), "x");
  assert.match(await edit({ path: "b.txt", old_text: "x", new_text: "y" }), /modificato$/);
});
