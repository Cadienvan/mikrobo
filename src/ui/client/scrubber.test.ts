import { test } from "node:test";
import assert from "node:assert/strict";
import type { TimelineItem } from "./session-state.js";
import { firstShownRow, nearestMark, placeMarks, shortLabel, startToReach, userMarks } from "./scrubber.js";

const msg = (id: number, role: "user" | "assistant" | "command", text: string): TimelineItem => ({ kind: "message", id, role, text });

test("shortLabel keeps the first words, cut to a readable length", () => {
  assert.equal(shortLabel("fix  the build "), "fix the build");
  assert.equal(shortLabel("  please   fix the build on main today\nthanks"), "please fix the build on…");
  assert.equal(shortLabel("a".repeat(40)), `${"a".repeat(32)}…`);
});

test("userMarks takes the user's messages, not commands nor replies, with their row", () => {
  const rows = [msg(1, "user", "first one"), msg(2, "assistant", "ok"), msg(3, "user", "/model x"), msg(4, "command", "done"), msg(5, "user", "second")];
  assert.deepEqual(userMarks(rows).map((m) => [m.row, m.id, m.label]), [[0, 1, "first one"], [4, 5, "second"]]);
});

test("placeMarks spreads marks over the rail and labels only those with room", () => {
  const marks = [0, 1, 50, 99].map((row) => ({ row, id: row, label: `m${row}`, text: "" }));
  const placed = placeMarks(marks, 100, 990, 20);
  assert.deepEqual(placed.map((p) => [p.top, p.labelled]), [[0, true], [10, false], [500, true], [990, true]]);
  assert.deepEqual(placeMarks(marks.slice(0, 1), 1, 500, 20).map((p) => p.top), [0]);
});

test("nearestMark finds the closest mark, or none", () => {
  const placed = [{ top: 0 }, { top: 100 }, { top: 300 }];
  assert.equal(nearestMark(placed, 180), placed[1]);
  assert.equal(nearestMark(placed, 260), placed[2]);
  assert.equal(nearestMark([], 10), null);
});

test("the page shows the newest rows, and grows enough to reach an older one with some margin", () => {
  assert.equal(firstShownRow(500, 80), 420);
  assert.equal(firstShownRow(30, 80), 0);
  assert.equal(startToReach(100, 420), 94);
  assert.equal(startToReach(480, 420), 420, "a row already shown changes nothing");
  assert.equal(startToReach(2, 420), 0);
});
