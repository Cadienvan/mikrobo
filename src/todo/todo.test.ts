import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { Conversation, runIn } from "../conversation.js";
import { MAX_TODOS, countDone, parseTodos, renderTodos } from "./todo.js";
import todo from "../tools/todo/index.js";

test("parseTodos: recognises the three states and trims spaces", () => {
  assert.deepEqual(parseTodos(["[ ] a", " [~]  b ", "[x] c"]), [
    { text: "a", status: "pending" },
    { text: "b", status: "doing" },
    { text: "c", status: "done" },
  ]);
});

test("parseTodos: empty list allowed", () => assert.deepEqual(parseTodos([]), []));

test("parseTodos: rejects items without a marker, without text or not strings", () => {
  for (const bad of ["todo", "[ ]", "[y] x", "[ ]   ", 3, null])
    assert.throws(() => parseTodos([bad]), /Item 1 is invalid/, String(bad));
});

test("parseTodos: only one item in progress and at most MAX_TODOS items", () => {
  assert.throws(() => parseTodos(["[~] a", "[~] b"]), /Only one item/);
  assert.equal(parseTodos(Array(MAX_TODOS).fill("[ ] x")).length, MAX_TODOS);
  assert.throws(() => parseTodos(Array(MAX_TODOS + 1).fill("[ ] x")), /At most/);
  assert.throws(() => parseTodos("[ ] a"), /list of strings/);
});

test("renderTodos and countDone", () => {
  const items = parseTodos(["[x] a", "[~] b", "[ ] c"]);
  assert.equal(countDone(items), 1);
  assert.equal(renderTodos(items), "1/3 done\n[x] a\n[~] b\n[ ] c");
  assert.equal(renderTodos([]), "List cleared");
});

test("todo_set: emits the event with the list and replies with the list", async () => {
  const lines: string[] = [];
  const original = fs.appendFileSync;
  fs.appendFileSync = ((_file: unknown, text: string) => void lines.push(text)) as typeof fs.appendFileSync;
  syncBuiltinESMExports();
  try {
    const conversation = new Conversation("s-todo");
    const out = await runIn(conversation, () =>
      todo.exec({ items: ["[x] a", "[~] b"] }, { agentId: "main", signal: new AbortController().signal })
    );
    assert.equal(out, "1/2 done\n[x] a\n[~] b");
    const event = JSON.parse(lines[0]);
    assert.equal(event.kind, "todo");
    assert.equal(event.agent, "main");
    assert.equal(event.text, "1/2");
    assert.deepEqual(event.data.items, [{ text: "a", status: "done" }, { text: "b", status: "doing" }]);
    await assert.rejects(
      runIn(conversation, () => todo.exec({ items: ["nothing"] }, { agentId: "main", signal: new AbortController().signal })),
      /is invalid/
    );
    assert.equal(lines.length, 1, "an invalid list emits nothing");
  } finally {
    fs.appendFileSync = original;
    syncBuiltinESMExports();
  }
});
