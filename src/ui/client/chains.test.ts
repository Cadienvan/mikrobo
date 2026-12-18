import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDuration, groupChains, groupRuns } from "./chains.js";
import type { TimelineItem } from "./session-state.js";

let n = 0;
const tool = (name: string, ms: number | null, over: Partial<Extract<TimelineItem, { kind: "tool" }>> = {}): TimelineItem => ({
  kind: "tool", id: ++n, name, args: {}, raw: name, startedAt: "t", ms, result: ms === null ? null : { text: "ok", error: false }, ...over,
});
const reasoning = (seconds: number | null): TimelineItem => ({ kind: "reasoning", id: ++n, text: "r", seconds });
const message = (text: string): TimelineItem => ({ kind: "message", id: ++n, role: "assistant", text });

test("two or more tool calls in a row, with the reasoning between them, become one chain that adds up every time", () => {
  const items = [message("hi"), reasoning(5), tool("skill_load", 400), reasoning(6), tool("agent_spawn", 1600), reasoning(1), tool("agent_list", 100), message("done")];
  const rows = groupChains(items);
  assert.deepEqual(rows.map((r) => r.kind), ["message", "chain", "message"]);
  const chain = rows[1] as Extract<(typeof rows)[number], { kind: "chain" }>;
  assert.equal(chain.items.length, 6, "the reasoning inside it belongs to it");
  assert.equal(chain.tools.length, 3);
  assert.equal(chain.ms, 5000 + 400 + 6000 + 1600 + 1000 + 100);
  assert.equal(chain.id, items[1].id, "keyed by its first item");
  assert.deepEqual([chain.running, chain.failed], [false, false]);
});

test("a single tool call, or reasoning alone, stays as it is", () => {
  const items = [reasoning(3), tool("read_file", 50), message("x"), reasoning(38), message("y"), tool("a", 1), message("z")];
  assert.deepEqual(groupChains(items), items);
});

test("a chain is running while a call has no result, and failed when a call failed", () => {
  const running = groupChains([tool("a", 10), tool("b", null)])[0] as { running: boolean; failed: boolean; ms: number };
  assert.deepEqual([running.running, running.failed, running.ms], [true, false, 10], "a call still running adds nothing yet");
  const failed = groupChains([tool("a", 10), tool("b", 20, { result: { text: "boom", error: true } })])[0] as { failed: boolean };
  assert.equal(failed.failed, true);
  const exit = groupChains([tool("bash", 10, { result: { text: "exit code: 2\n", error: false } }), tool("b", 20)])[0] as { failed: boolean };
  assert.equal(exit.failed, true, "a command that exits with an error counts");
});

test("a chain ends at anything that is not a tool call or reasoning", () => {
  const rows = groupChains([tool("a", 1), tool("b", 1), { kind: "note", id: ++n, text: "n" }, tool("c", 1), tool("d", 1)]);
  assert.deepEqual(rows.map((r) => r.kind), ["chain", "note", "chain"]);
});

test("a run keeps the key of its first item before and after it becomes a chain", () => {
  const first = reasoning(1);
  const one = groupRuns([message("hi"), first, tool("a", 5)]);
  const two = groupRuns([message("hi"), first, tool("a", 5), reasoning(1), tool("b", null)]);
  assert.deepEqual([one[1].kind, one[1].id, (one[1] as { chain: unknown }).chain], ["run", first.id, null]);
  assert.deepEqual([two[1].kind, two[1].id, (two[1] as { chain: { tools: unknown[] } }).chain.tools.length], ["run", first.id, 2]);
});

test("durations: tenths under ten seconds, whole seconds, then minutes", () => {
  assert.deepEqual([0, 400, 1600, 9949, 10_000, 59_400, 60_000, 125_000].map(formatDuration), ["0.0s", "0.4s", "1.6s", "9.9s", "10s", "59s", "1m 0s", "2m 5s"]);
});
