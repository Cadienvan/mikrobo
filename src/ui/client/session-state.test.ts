import { test } from "node:test";
import assert from "node:assert/strict";
import type { ActivityEvent, StreamMessage } from "./protocol.js";
import { activeAgents, finishedAgents, initialState, reduce, type SessionState } from "./session-state.js";

let clock = Date.parse("2026-12-17T10:00:00Z");
const ev = (agent: string, kind: ActivityEvent["kind"], text = "", extra: Partial<ActivityEvent> = {}): StreamMessage => ({
  type: "event",
  event: { ts: new Date((clock += 1000)).toISOString(), agent, kind, text, ...extra },
});
const reset = (events: StreamMessage[], extra: Partial<Extract<StreamMessage, { type: "reset" }>> = {}): StreamMessage => ({
  type: "reset",
  tab: "t1",
  session: "s1",
  events: events.map((m) => (m as { event: ActivityEvent }).event),
  busy: true,
  activeAgents: [],
  ...extra,
});
const run = (...messages: StreamMessage[]) => reduce(initialState(), messages);

test("reset replays history and marks the state loaded", () => {
  const s = run(reset([ev("main", "user", "hi"), ev("main", "assistant", "hello")]));
  assert.equal(s.loaded, true);
  assert.equal(s.session, "s1");
  assert.deepEqual(s.main.map((i) => i.kind === "message" && i.role), ["user", "assistant"]);
});

test("reset after events clears everything first", () => {
  const before = run(ev("main", "user", "old"), ev("main", "usage", "", { tokens: { input: 5, output: 1 } }));
  const s = reduce(before, [reset([])]);
  assert.equal(s.main.length, 0);
  assert.deepEqual(s.totals, { input: 0, output: 0 });
});

test("reset with busy false turns main thinking off; unfinished agents not active become killed", () => {
  const s = run(
    reset([ev("main", "thinking", "on"), ev("a1", "spawn", "task", { to: "m" }), ev("a2", "spawn", "t2", { to: "m" }), ev("a2", "thinking", "on")], {
      busy: false,
      activeAgents: ["a1"],
    }),
  );
  assert.equal(s.mainThinking, false);
  assert.equal(s.agents.a1.status, "running");
  assert.equal(s.agents.a2.status, "killed");
  assert.equal(s.agents.a2.thinking, false);
});

test("reset restores partials", () => {
  const s = run(reset([], { partials: { main: "half" } }));
  assert.equal(s.partials.main, "half");
});

test("deltas accumulate and are dropped when that agent stops thinking", () => {
  let s = run(ev("main", "thinking", "on"), { type: "delta", agent: "main", text: "Hel" }, { type: "delta", agent: "main", text: "lo" });
  assert.equal(s.partials.main, "Hello");
  s = reduce(s, [ev("main", "thinking", "off")]);
  assert.equal("main" in s.partials, false);
});

test("a delta for an unknown sub-agent is ignored", () => {
  const s = run({ type: "delta", agent: "ghost", text: "x" });
  assert.deepEqual(s.partials, {});
});

test("tool and tool_result merge by agent and call, with the error flag", () => {
  const s = run(
    ev("main", "tool", "bash", { data: { call: "c1", args: { command: "ls" } } }),
    ev("main", "tool", "read_file", { data: { call: "c2", args: { path: "a" } } }),
    ev("main", "tool_result", "exit code: 1", { data: { call: "c1", error: true } }),
    ev("main", "tool_result", "content", { data: { call: "c2" } }),
    ev("main", "tool_result", "lost", { data: { call: "nope" } }),
  );
  const [bash, read] = s.main;
  assert.ok(bash.kind === "tool" && read.kind === "tool");
  assert.deepEqual(bash.result, { text: "exit code: 1", error: true });
  assert.deepEqual(read.result, { text: "content", error: false });
  assert.equal(s.main.length, 2);
});

test("earlier states are not mutated by later batches", () => {
  const first = run(ev("main", "tool", "bash", { data: { call: "c1", args: {} } }));
  const second = reduce(first, [ev("main", "tool_result", "ok", { data: { call: "c1" } })]);
  assert.ok(first.main[0].kind === "tool" && first.main[0].result === null);
  assert.ok(second.main[0].kind === "tool" && second.main[0].result !== null);
});

test("a message lands in both logs with its type suffix", () => {
  const s = run(ev("a1", "spawn", "task", { to: "m" }), ev("a1", "message", "done it", { to: "main", data: { type: "result" } }));
  const [inMain] = s.main;
  const [inAgent] = s.agents.a1.log;
  assert.ok(inMain.kind === "message-note" && inAgent.kind === "message-note");
  assert.equal(inMain.label, "a1 → main · final result");
  assert.equal(inAgent.text, "done it");
});

test("a message between sessions shows once in main, labelled with the other session", () => {
  const s = run(
    ev("main", "message", "tests green?", { to: "session b2", data: { type: "message" } }),
    ev("main", "message", "yes", { to: "main", data: { type: "end", from: "session b2" } }),
  );
  assert.deepEqual(
    s.main.map((i) => i.kind === "message-note" && [i.label, i.text]),
    [["main → session b2", "tests green?"], ["session b2 → main · end", "yes"]],
  );
  assert.deepEqual(s.agentOrder, []);
});

test("an answer becomes a question/answer pair with its via", () => {
  const s = run(ev("a1", "answer", "yes", { data: { question: "Proceed?", via: "auto" } }));
  assert.deepEqual(
    s.main.map((i) => i.kind === "answer" && [i.agent, i.question, i.text, i.via]),
    [["a1", "Proceed?", "yes", "auto"]],
  );
});

test("status moves an agent between active and completed, and back when reopened", () => {
  let s = run(ev("a1", "spawn", "task", { to: "m", data: { tier: "low", effort: "high" } }));
  assert.deepEqual([s.agents.a1.model, s.agents.a1.tier, s.agents.a1.effort], ["m", "low", "high"]);
  s = reduce(s, [ev("a1", "status", "finished")]);
  assert.deepEqual([activeAgents(s).length, finishedAgents(s).length], [0, 1]);
  s = reduce(s, [ev("a1", "status", "running")]);
  assert.deepEqual([activeAgents(s).length, finishedAgents(s).length], [1, 0]);
  s = reduce(s, [ev("a1", "status", "error", { data: { reason: "boom" } })]);
  assert.equal(s.agents.a1.reason, "boom");
});

test("events of an unknown sub-agent create its card", () => {
  const s = run(ev("a9", "assistant", "hi"));
  assert.equal(s.agents.a9.status, "running");
  assert.equal(s.agents.a9.log.length, 1);
});

test("usage sums per agent and per session; usage without tokens is ignored", () => {
  const s = run(
    ev("a1", "spawn", "t", { to: "m" }),
    ev("a1", "usage", "", { tokens: { input: 10, output: 2 } }),
    ev("main", "usage", "", { tokens: { input: 5, output: 1 } }),
    ev("main", "usage", ""),
  );
  assert.deepEqual(s.totals, { input: 15, output: 3 });
  assert.deepEqual([s.agents.a1.input, s.agents.a1.output], [10, 2]);
});

test("todo goes to main or to the agent; missing items mean an empty list", () => {
  const items = [{ text: "x", status: "done" }];
  const s = run(ev("main", "todo", "", { data: { items } }), ev("a1", "todo", "", { data: {} }));
  assert.deepEqual(s.mainTodo, items);
  assert.deepEqual(s.agents.a1.todo, []);
});

test("config and unknown kinds are ignored", () => {
  const s = run(ev("main", "config", ""), ev("main", "nonsense" as ActivityEvent["kind"], "x"));
  assert.equal(s.main.length, 0);
});

function reasoningFor(agent: string, s: SessionState) {
  const list = agent === "main" ? s.main : s.agents[agent].log;
  return list.filter((i) => i.kind === "reasoning");
}

for (const agent of ["main", "a1"]) {
  test(`reasoning deltas accumulate, then the reasoning event becomes an item with its duration (${agent})`, () => {
    const spawn = agent === "main" ? [] : [ev(agent, "spawn", "t", { to: "m" })];
    clock = Date.parse("2026-12-17T11:00:00Z");
    let s = run(...spawn, ev(agent, "thinking", "on"), { type: "delta", agent, text: "a", reasoning: true }, { type: "delta", agent, text: "b", reasoning: true });
    assert.equal(s.reasoningPartials[agent], "ab");
    s = reduce(s, [ev(agent, "reasoning", "ab"), ev(agent, "thinking", "off")]);
    assert.equal(agent in s.reasoningPartials, false);
    const [item] = reasoningFor(agent, s);
    assert.ok(item.kind === "reasoning");
    assert.equal(item.text, "ab");
    assert.equal(item.seconds, 1);
  });
}

test("reasoning survives a reset replay; an empty reasoning event is ignored", () => {
  const s = run(reset([ev("main", "thinking", "on"), ev("main", "reasoning", "why"), ev("main", "reasoning", ""), ev("main", "thinking", "off")]));
  assert.deepEqual(reasoningFor("main", s).map((i) => i.kind === "reasoning" && i.text), ["why"]);
});

test("a reasoning partial is dropped when thinking goes off", () => {
  const s = run(ev("main", "thinking", "on"), { type: "delta", agent: "main", text: "a", reasoning: true }, ev("main", "thinking", "off"));
  assert.deepEqual(s.reasoningPartials, {});
});

test("state normalizes tabs from an older server", () => {
  const s = run({
    type: "state",
    workspace: "/w",
    home: "/h",
    tabs: [{ id: "t1", session: "s", title: "", busy: false, pending: 2, model: "m", effort: null, tier: null } as never],
    network: false, setupNeeded: false,
    context: { used: 1, total: 2, estimated: false },
    pending: [],
    questions: [],
    queued: [],
  });
  const [tab] = s.server!.tabs;
  assert.deepEqual([tab.approvals, tab.questions, tab.error], [2, 0, null]);
});

test("a tool call keeps when it started and how long it took, from its own call to its own result", () => {
  const s = run(
    ev("main", "tool", "bash", { ts: "2026-01-01T00:00:00.000Z", data: { call: "c1", args: {} } }),
    ev("main", "tool", "read_file", { ts: "2026-01-01T00:00:01.000Z", data: { call: "c2", args: {} } }),
    ev("main", "tool_result", "ok", { ts: "2026-01-01T00:00:01.500Z", data: { call: "c2" } }),
    ev("main", "tool_result", "ok", { ts: "2026-01-01T00:00:12.000Z", data: { call: "c1" } }),
  );
  const [bash, read] = s.main;
  assert.ok(bash.kind === "tool" && read.kind === "tool");
  assert.deepEqual([bash.startedAt, bash.ms, read.ms], ["2026-01-01T00:00:00.000Z", 12000, 500]);
  const pending = run(ev("main", "tool", "bash", { data: { call: "c9", args: {} } })).main[0];
  assert.ok(pending.kind === "tool" && pending.ms === null);
});

test("approval notes say whether the request was asked, approved or denied", () => {
  const s = run(ev("main", "approval", "asks for approval: run code"), ev("main", "approval", "approved (always)"), ev("main", "approval", "denied"));
  assert.deepEqual(s.main.map((i) => i.kind === "note" && i.tone), ["asked", "approved", "denied"]);
});
