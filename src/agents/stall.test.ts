import { test } from "node:test";
import assert from "node:assert/strict";
import { stallOf, type StepRecord } from "./stall.js";

const step = (text: string, ...calls: [string, unknown?][]): StepRecord => ({ text, calls: calls.map(([name, args]) => ({ name, arguments: args ?? {} })) });

test("three steps in a row that only wait end the main agent's turn, whatever the text and the arguments", () => {
  const steps = [step("a", ["sleep", { seconds: 1 }]), step("b", ["agent_list"]), step("c", ["sleep", { seconds: 9 }], ["agent_list"])];
  assert.equal(stallOf(steps, true), "waiting");
  assert.equal(stallOf(steps.slice(1), true), undefined, "two are not enough");
  assert.equal(stallOf(steps, false), undefined, "a sub-agent has nobody to wake it: it may poll");
});

test("one step that does something breaks the wait, and so does a step that is only text", () => {
  const wait = step("", ["sleep"]);
  assert.equal(stallOf([wait, wait, step("", ["read_file", { path: "a" }]), wait, wait], true), undefined);
  assert.equal(stallOf([wait, wait, wait, step("hi", ["sleep"], ["bash"])], true), undefined);
  assert.equal(stallOf([], true), undefined);
});

test("the same text and the same calls three times in a row is a repeat; any difference is not", () => {
  const same = step(" same ", ["read_file", { path: "a" }]);
  assert.equal(stallOf([same, same, step("same", ["read_file", { path: "a" }])], false), "repeat", "spaces around the text do not count");
  assert.equal(stallOf([same, same], false), undefined);
  assert.equal(stallOf([same, same, step("same", ["read_file", { path: "b" }])], false), undefined);
  assert.equal(stallOf([step("x"), same, same, same], false), "repeat", "only the last steps count");
  assert.equal(stallOf([same, same, same, step("other", ["read_file", { path: "a" }])], false), undefined, "the run ended");
});
