import { test } from "node:test";
import assert from "node:assert/strict";
import { Conversation } from "../conversation.js";
import { tabView } from "./tab-view.js";

const approval = (id: number) => ({ id }) as unknown as Conversation["pending"][number];
const question = (id: number) => ({ id }) as unknown as Conversation["questions"][number];

test("tabView splits approvals and questions and keeps their sum in pending", () => {
  const c = new Conversation("tv1");
  assert.deepEqual([tabView(c, {}).approvals, tabView(c, {}).questions, tabView(c, {}).pending], [0, 0, 0]);
  c.pending.push(approval(1));
  c.questions.push(question(1), question(2));
  const view = tabView(c, {});
  assert.equal(view.approvals, 1);
  assert.equal(view.questions, 2);
  assert.equal(view.pending, 3);
  c.pending.push(approval(2));
  assert.equal(tabView(c, {}).approvals, 2);
});

test("tabView reports the last turn error, null by default", () => {
  const c = new Conversation("tv2");
  assert.equal(tabView(c, {}).error, null);
  c.turnError = "Ollama is not responding";
  assert.equal(tabView(c, {}).error, "Ollama is not responding");
});
