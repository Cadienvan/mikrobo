import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { Conversation, runIn } from "../conversation.js";
import { MAX_TODOS, countDone, parseTodos, renderTodos } from "./todo.js";
import todo from "../tools/todo/index.js";

test("parseTodos: riconosce i tre stati e toglie gli spazi", () => {
  assert.deepEqual(parseTodos(["[ ] a", " [~]  b ", "[x] c"]), [
    { text: "a", status: "pending" },
    { text: "b", status: "doing" },
    { text: "c", status: "done" },
  ]);
});

test("parseTodos: lista vuota ammessa", () => assert.deepEqual(parseTodos([]), []));

test("parseTodos: rifiuta voci senza marcatore, senza testo o non stringa", () => {
  for (const bad of ["fare", "[ ]", "[y] x", "[ ]   ", 3, null])
    assert.throws(() => parseTodos([bad]), /Voce 1 non valida/, String(bad));
});

test("parseTodos: una sola voce in corso e al massimo MAX_TODOS voci", () => {
  assert.throws(() => parseTodos(["[~] a", "[~] b"]), /Una sola voce/);
  assert.equal(parseTodos(Array(MAX_TODOS).fill("[ ] x")).length, MAX_TODOS);
  assert.throws(() => parseTodos(Array(MAX_TODOS + 1).fill("[ ] x")), /Al massimo/);
  assert.throws(() => parseTodos("[ ] a"), /lista di stringhe/);
});

test("renderTodos e countDone", () => {
  const items = parseTodos(["[x] a", "[~] b", "[ ] c"]);
  assert.equal(countDone(items), 1);
  assert.equal(renderTodos(items), "1/3 fatte\n[x] a\n[~] b\n[ ] c");
  assert.equal(renderTodos([]), "Elenco svuotato");
});

test("todo_set: emette l'evento con la lista e risponde con la lista", async () => {
  const lines: string[] = [];
  const original = fs.appendFileSync;
  fs.appendFileSync = ((_file: unknown, text: string) => void lines.push(text)) as typeof fs.appendFileSync;
  syncBuiltinESMExports();
  try {
    const conversation = new Conversation("s-todo");
    const out = await runIn(conversation, () =>
      todo.exec({ items: ["[x] a", "[~] b"] }, { agentId: "main", signal: new AbortController().signal })
    );
    assert.equal(out, "1/2 fatte\n[x] a\n[~] b");
    const event = JSON.parse(lines[0]);
    assert.equal(event.kind, "todo");
    assert.equal(event.agent, "main");
    assert.equal(event.text, "1/2");
    assert.deepEqual(event.data.items, [{ text: "a", status: "done" }, { text: "b", status: "doing" }]);
    await assert.rejects(
      runIn(conversation, () => todo.exec({ items: ["niente"] }, { agentId: "main", signal: new AbortController().signal })),
      /non valida/
    );
    assert.equal(lines.length, 1, "una lista non valida non emette nulla");
  } finally {
    fs.appendFileSync = original;
    syncBuiltinESMExports();
  }
});
