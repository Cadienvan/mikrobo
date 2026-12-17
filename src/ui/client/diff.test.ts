import { test } from "node:test";
import assert from "node:assert/strict";
import { editView, lineDiff } from "./diff.js";

const tags = (lines: { type: string; text: string }[]) => lines.map((l) => `${{ context: " ", add: "+", remove: "-" }[l.type]}${l.text}`);

test("lineDiff: replace, insert-only, delete-only", () => {
  assert.deepEqual(tags(lineDiff("a\nb\nc", "a\nB\nc")), [" a", "-b", "+B", " c"]);
  assert.deepEqual(tags(lineDiff("a\nc", "a\nb\nc")), [" a", "+b", " c"]);
  assert.deepEqual(tags(lineDiff("a\nb\nc", "a\nc")), [" a", "-b", " c"]);
});

test("lineDiff beyond 2000 lines falls back to all removed then all added", () => {
  const big = Array.from({ length: 2001 }, (_, i) => String(i)).join("\n");
  const lines = lineDiff(big, "x");
  assert.equal(lines.filter((l) => l.type === "remove").length, 2001);
  assert.deepEqual(lines.at(-1), { type: "add", text: "x" });
  assert.equal(lines.filter((l) => l.type === "context").length, 0);
});

test("editView: create, single edit, multi edit, write_file", () => {
  const create = editView("edit_file", { path: "a", new_text: "x\ny" });
  assert.ok(create.mode === "diff" && create.added === 2 && create.removed === 0);
  const single = editView("edit_file", { path: "a", old_text: "x", new_text: "y\nz" });
  assert.ok(single.mode === "diff" && single.hunks.length === 1 && single.added === 2 && single.removed === 1);
  const multi = editView("edit_file", { path: "a", old_texts: ["a", "b"], new_texts: ["c", "d"] });
  assert.ok(multi.mode === "diff" && multi.hunks.length === 2 && multi.added === 2 && multi.removed === 2);
  const write = editView("write_file", { path: "a", content: "1\n2\n3" });
  assert.ok(write.mode === "diff" && write.added === 3);
});

test("editView falls back to JSON on mismatched or missing values", () => {
  for (const args of [
    { path: "a", old_texts: ["a"], new_texts: ["b", "c"] },
    { path: "a", old_texts: ["a"] },
    { path: "a", old_texts: [1], new_texts: ["b"] },
    { path: "a", old_text: "x" },
  ]) {
    const v = editView("edit_file", args);
    assert.ok(v.mode === "json" && v.text === JSON.stringify(args, null, 2), JSON.stringify(args));
  }
  assert.equal(editView("write_file", { path: "a" }).mode, "json");
});
