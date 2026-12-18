import { test } from "node:test";
import assert from "node:assert/strict";
import type { TabInfo } from "./protocol.js";
import { attentionSummary, documentTitle, emptyAlertMemory, newAlerts, nextUnread, tabAttention, totalPending } from "./attention.js";

const tab = (id: string, extra: Partial<TabInfo> = {}): TabInfo => ({
  id, session: "s", title: "", busy: false, pending: 0, approvals: 0, questions: 0, error: null, model: "m", effort: null, tier: null, auto: "off", ...extra,
});

test("tabAttention precedence: needs-you > working > error > unread > idle", () => {
  assert.deepEqual(tabAttention(tab("a", { approvals: 1, questions: 1, busy: true, error: "x" }), true), { state: "needs-you", kind: "approval", label: "Needs your approval" });
  assert.equal(tabAttention(tab("a", { questions: 1, busy: true }), true).kind, "question");
  assert.equal(tabAttention(tab("a", { busy: true, error: "x" }), true).state, "working");
  assert.deepEqual(tabAttention(tab("a", { error: "Ollama down" }), true), { state: "error", kind: null, label: "Last turn failed: Ollama down" });
  assert.equal(tabAttention(tab("a"), true).state, "unread");
  assert.equal(tabAttention(tab("a"), false).state, "idle");
});

test("nextUnread: off-screen tab finishing becomes unread; active tab never; closed tabs drop out", () => {
  const prev = [tab("a", { busy: true }), tab("b", { busy: true }), tab("c")];
  const next = [tab("a"), tab("b"), tab("c")];
  assert.deepEqual([...nextUnread(prev, next, "b", new Set())], ["a"]);
  assert.deepEqual([...nextUnread(next, next, "a", new Set(["a", "c"]))], ["c"], "opening a clears it");
  assert.deepEqual([...nextUnread(next, [tab("a")], null, new Set(["c"]))], [], "closed tab drops out");
});

test("attentionSummary and documentTitle", () => {
  assert.equal(attentionSummary(0, 0), null);
  assert.equal(attentionSummary(1, 0), "1 approval waiting");
  assert.equal(attentionSummary(2, 1), "2 approvals · 1 question waiting");
  assert.equal(attentionSummary(0, 3), "3 questions waiting");
  assert.equal(totalPending([tab("a", { approvals: 1 }), tab("b", { questions: 2 })]), 3);
  assert.equal(documentTitle("/Users/x/mikrobo", 0), "mikrobo · MIKROBO");
  assert.equal(documentTitle("/Users/x/mikrobo/", 3), "(3) mikrobo · MIKROBO");
});

test("newAlerts: each id once on the active tab, count increases on others, no text", () => {
  const state = {
    tabs: [tab("a", { approvals: 1 }), tab("b")],
    pending: [{ id: 7, agent: "main", title: "run rm", detail: "rm -rf", allowAlways: false }],
    questions: [],
  };
  let { alerts, memory } = newAlerts(emptyAlertMemory(), state, "a");
  assert.deepEqual(alerts, [{ tab: "a", agent: "main", kind: "approval" }]);
  ({ alerts, memory } = newAlerts(memory, state, "a"));
  assert.deepEqual(alerts, [], "same state twice: no repeat");

  const later = { ...state, tabs: [tab("a", { approvals: 1 }), tab("b", { questions: 1 })] };
  ({ alerts, memory } = newAlerts(memory, later, "a"));
  assert.deepEqual(alerts, [{ tab: "b", agent: null, kind: "question" }]);
  ({ alerts } = newAlerts(memory, { ...later, tabs: [tab("a", { approvals: 1 }), tab("b", { questions: 1, approvals: 1 })] }, "a"));
  assert.deepEqual(alerts, [{ tab: "b", agent: null, kind: "approval" }]);
  for (const alert of alerts) assert.deepEqual(Object.keys(alert).sort(), ["agent", "kind", "tab"]);
});
