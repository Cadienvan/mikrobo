import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { applyEdits } from "./apply-edits.js";

test("applyEdits: one edit, like the classic edit_file", () => {
  assert.equal(applyEdits("a b c", ["b"], ["X"], "f"), "a X c");
});

test("applyEdits: several edits in order, each on the already edited text", () => {
  assert.equal(applyEdits("x", ["x", "y"], ["y", "z"], "f"), "z");
  assert.equal(applyEdits("one two", ["one", "two"], ["1", "2"], "f"), "1 2");
  // after the first one the text has two "two": the second is ambiguous and the result is not applied
  assert.throws(() => applyEdits("one two", ["one", "two"], ["two", "x"], "f"), /more than once.*edit 2 of 2/);
});

test("applyEdits: all or nothing (the error says which edit)", () => {
  assert.throws(() => applyEdits("a b", ["a", "zzz"], ["1", "2"], "f"), /not found in "f" \(edit 2 of 2\)/);
  assert.throws(() => applyEdits("a a", ["a"], ["1"], "f"), /appears more than once in "f": add/);
});

test("applyEdits: lists of different length, empty, or with an empty old", () => {
  assert.throws(() => applyEdits("a", ["a"], [], "f"), /same number/);
  assert.throws(() => applyEdits("a", ["a"], ["1", "2"], "f"), /same number/);
  assert.throws(() => applyEdits("a", [], [], "f"), /No edits/);
  assert.throws(() => applyEdits("a", ["a", ""], ["1", "2"], "f"), /empty old_text \(edit 2 of 2\)/);
});

// The workspace is fixed when paths.ts is imported: change directory before loading the tool.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-edit-")));
process.chdir(ws);
const files = (await import("./index.js")).default;
const { Conversation, runIn } = await import("../../conversation.js");
const edit = (args: Record<string, unknown>) =>
  runIn(new Conversation("s-edit"), () => files.edit_file.exec(args, { agentId: "main", signal: new AbortController().signal }));

test("edit_file: several edits in the same file, and nothing if one fails", async () => {
  const file = path.join(ws, "a.txt");
  fs.writeFileSync(file, "alfa\nbeta\ngamma\n");
  const out = await edit({ path: "a.txt", old_texts: ["alfa", "gamma"], new_texts: ["A", "G"] });
  assert.match(out, /edited \(2 edits\)/);
  assert.equal(fs.readFileSync(file, "utf-8"), "A\nbeta\nG\n");
  await assert.rejects(edit({ path: "a.txt", old_texts: ["A", "nope"], new_texts: ["1", "2"] }), /edit 2 of 2/);
  assert.equal(fs.readFileSync(file, "utf-8"), "A\nbeta\nG\n", "file untouched");
});

test("edit_file: the two forms do not mix and new_text is required", async () => {
  fs.writeFileSync(path.join(ws, "b.txt"), "x");
  await assert.rejects(edit({ path: "b.txt", old_text: "x", new_text: "y", old_texts: ["x"], new_texts: ["z"] }), /not both/);
  await assert.rejects(edit({ path: "b.txt", old_text: "x" }), /missing new_text/);
  await assert.rejects(edit({ path: "b.txt", old_texts: ["x"] }), /same number/);
  assert.equal(fs.readFileSync(path.join(ws, "b.txt"), "utf-8"), "x");
  assert.match(await edit({ path: "b.txt", old_text: "x", new_text: "y" }), /edited$/);
});
