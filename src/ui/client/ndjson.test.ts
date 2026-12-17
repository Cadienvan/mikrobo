import { test } from "node:test";
import assert from "node:assert/strict";
import { splitLines } from "./ndjson.js";

test("splitLines keeps a partial line for the next chunk", () => {
  const first = splitLines("", '{"a":1}\n{"b"');
  assert.deepEqual(first, { lines: ['{"a":1}'], rest: '{"b"' });
  const second = splitLines(first.rest, ':2}\n{"c":3}\n\n');
  assert.deepEqual(second, { lines: ['{"b":2}', '{"c":3}'], rest: "" });
});

test("splitLines returns nothing until a line ends", () => {
  assert.deepEqual(splitLines("", '{"a"'), { lines: [], rest: '{"a"' });
});
