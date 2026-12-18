import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createStore } from "./store.js";

const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);
const DAY = 86_400_000;
const tempStore = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-analytics-")));
  return { dir, store: createStore(path.join(dir, "sub", "analytics.db")) };
};
const call = (over = {}) => ({ session: "s1", workspace: "/w/a", agent: "main", model: "m1", input: 100, output: 10, ...over });
const tool = (over = {}) => ({ session: "s1", workspace: "/w/a", agent: "main", tool: "read_file", ok: true, ...over });

test("no I/O until first use, then the folder and the database are created", () => {
  const { dir, store } = tempStore();
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.deepEqual(store.report().folders, []);
  assert.ok(fs.existsSync(path.join(dir, "sub", "analytics.db")));
  store.close();
});

test("collection is on by default; off stops writing, keeps the data, on resumes", () => {
  const { store } = tempStore();
  assert.equal(store.isEnabled(), true);
  store.recordCall(call(), T0);
  store.setEnabled(false);
  assert.equal(store.isEnabled(), false);
  store.recordCall(call(), T0);
  store.recordTool(tool(), T0);
  assert.equal(store.report().totals.calls, 1, "what was collected stays readable");
  assert.equal(store.report().totals.toolCalls, 0);
  store.setEnabled(true);
  store.recordCall(call(), T0);
  assert.equal(store.report().totals.calls, 2);
  store.close();
});

test("the flag survives reopening the database", () => {
  const { dir, store } = tempStore();
  store.setEnabled(false);
  store.close();
  const again = createStore(path.join(dir, "sub", "analytics.db"));
  assert.equal(again.isEnabled(), false);
  again.close();
});

test("report groups by folder and session, sums tokens and tools, and lists models", () => {
  const { store } = tempStore();
  store.recordCall(call({ input: 100, output: 10 }), T0);
  store.recordCall(call({ input: 200, output: 20, model: "m2", agent: "sub1" }), T0 + 1000);
  store.recordTool(tool({ tool: "read_file" }), T0 + 500);
  store.recordTool(tool({ tool: "bash", ok: false }), T0 + 600);
  store.recordCall(call({ session: "s2", input: 7, output: 3 }), T0 + 2000);
  store.recordCall(call({ workspace: "/w/b", session: "s3", input: 1, output: 1 }), T0 + 3000);
  store.recordTool(tool({ workspace: "/w/b", session: "s3", tool: "read_file" }), T0 + 3000);

  const r = store.report();
  assert.deepEqual(r.totals, { calls: 4, input: 308, output: 34, toolCalls: 3 });
  assert.deepEqual(r.tools, [
    { tool: "read_file", count: 2, errors: 0 },
    { tool: "bash", count: 1, errors: 1 },
  ]);
  assert.deepEqual(r.folders.map((f) => f.workspace), ["/w/b", "/w/a"], "most recent folder first");
  const a = r.folders[1];
  assert.deepEqual({ calls: a.calls, input: a.input, output: a.output, toolCalls: a.toolCalls }, { calls: 3, input: 307, output: 33, toolCalls: 2 });
  assert.deepEqual(a.sessions.map((s) => s.session), ["s2", "s1"], "most recent session first");
  const s1 = a.sessions[1];
  assert.deepEqual({ calls: s1.calls, input: s1.input, toolCalls: s1.toolCalls, firstAt: s1.firstAt, lastAt: s1.lastAt }, { calls: 2, input: 300, toolCalls: 2, firstAt: T0, lastAt: T0 + 1000 });
  assert.deepEqual([...s1.models].sort(), ["m1", "m2"]);
  store.close();
});

test("the range includes from and excludes to", () => {
  const { store } = tempStore();
  for (const [i, at] of [T0 - DAY, T0, T0 + DAY].entries()) {
    store.recordCall(call({ session: `s${i}` }), at);
    store.recordTool(tool({ session: `s${i}` }), at);
  }
  const ids = (range: { from?: number; to?: number }) =>
    store.report(range).folders.flatMap((f) => f.sessions.map((s) => s.session)).sort();
  assert.deepEqual(ids({ from: T0 }), ["s1", "s2"]);
  assert.deepEqual(ids({ to: T0 + DAY }), ["s0", "s1"]);
  assert.deepEqual(ids({ from: T0, to: T0 + DAY }), ["s1"]);
  assert.deepEqual(ids({ from: T0 + 1, to: T0 + 2 }), []);
  assert.equal(store.report({ from: T0, to: T0 + DAY }).totals.toolCalls, 1, "tools are filtered too");
  store.close();
});

test("a session with tool calls but no model call still shows up", () => {
  const { store } = tempStore();
  store.recordTool(tool(), T0);
  const [s] = store.report().folders[0].sessions;
  assert.deepEqual({ calls: s.calls, toolCalls: s.toolCalls, models: s.models }, { calls: 0, toolCalls: 1, models: [] });
  store.close();
});

test("two stores on the same file see each other's writes (several processes share data/)", () => {
  const { dir, store } = tempStore();
  const other = createStore(path.join(dir, "sub", "analytics.db"));
  store.recordCall(call(), T0);
  other.recordCall(call({ session: "s2" }), T0);
  assert.equal(store.report().totals.calls, 2);
  store.close();
  other.close();
});

test("forgetSession removes only that session's calls and tool calls", () => {
  const { store } = tempStore();
  store.recordCall(call(), T0);
  store.recordTool(tool(), T0);
  store.recordCall(call({ session: "s2" }), T0);
  store.recordCall(call({ workspace: "/w/b" }), T0);
  store.forgetSession("/w/a", "s1");
  const report = store.report();
  assert.equal(report.totals.calls, 2);
  assert.equal(report.totals.toolCalls, 0);
  store.close();
});
