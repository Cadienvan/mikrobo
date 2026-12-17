import { test } from "node:test";
import assert from "node:assert/strict";
import { toRange } from "./range.js";

test("no dates, no bounds", () => assert.deepEqual(toRange(), {}));

test("from is the start of the local day, to is the start of the day after (both days included)", () => {
  const r = toRange("2026-12-10", "2026-12-10");
  assert.equal(r.from, new Date(2026, 11, 10).getTime());
  assert.equal(r.to, new Date(2026, 11, 11).getTime());
});

test("the day after crosses month and year ends", () => {
  assert.equal(toRange(undefined, "2026-12-31").to, new Date(2027, 0, 1).getTime());
  assert.equal(toRange(undefined, "2026-02-28").to, new Date(2026, 2, 1).getTime());
});

test("a single bound leaves the other open", () => {
  assert.equal(toRange("2026-12-10").to, undefined);
  assert.equal(toRange(undefined, "2026-12-10").from, undefined);
});

test("malformed or impossible dates are rejected, naming the flag", () => {
  assert.throws(() => toRange("10/12/2026"), /--from.*YYYY-MM-DD/);
  assert.throws(() => toRange(undefined, "2026-02-30"), /--to/);
  assert.throws(() => toRange("2026-13-01"), /--from/);
});

test("from after to is rejected, from equal to is a one-day range", () => {
  assert.throws(() => toRange("2026-12-11", "2026-12-10"), /after/);
  assert.doesNotThrow(() => toRange("2026-12-10", "2026-12-10"));
});
