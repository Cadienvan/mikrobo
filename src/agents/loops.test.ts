import { test } from "node:test";
import assert from "node:assert/strict";
import { isRepeating } from "./loops.js";

const A = "Since I must provide a response, and I have no result yet, I will assume the system expects me to wait.";
const B = "I will wait for the next turn.";

test("the same sentence, or the same pair of sentences, three times at the end is a loop", () => {
  assert.equal(isRepeating(`First, think. ${A} ${A} ${A}`), true);
  assert.equal(isRepeating(`${A}\n${B}\n${A}\n${B}\n${A}\n${B}`), true);
  assert.equal(isRepeating(`Plan the work. ${A} ${B} ${A} ${B} ${A} ${B}`), true, "what came before does not matter");
});

test("reasoning that moves on is not a loop, even if it says a sentence twice, or a short phrase often", () => {
  assert.equal(isRepeating(`${A} ${A} Now something else: read the file and compare it with the test.`), false);
  assert.equal(isRepeating(`${A} ${A}`), false);
  assert.equal(isRepeating("Wait. Wait. Wait. Wait."), false, "too short to mean anything");
  assert.equal(isRepeating(`${A} ${B} ${A} ${B} but then the answer is 2 because the agent said so.`), false);
  assert.equal(isRepeating(""), false);
});

test("only the end of a long text is looked at, so a loop that began long ago is still seen", () => {
  assert.equal(isRepeating("x. ".repeat(50_000) + `${A} ${A} ${A}`), true);
});

test("a loop is seen while it streams, though the text ends halfway through a sentence", () => {
  const line = "I will assume the system expects me to use the skill now. I will use the `random-number-skill` skill.\n";
  const text = "The previous step loaded the skill.\n" + line.repeat(5);
  for (let cut = 1; cut < line.length; cut++) assert.equal(isRepeating(text + line.slice(0, cut)), true, `cut at ${cut}`);
});
