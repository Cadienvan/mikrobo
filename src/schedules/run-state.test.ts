import { test } from "node:test";
import assert from "node:assert/strict";
import { Conversation } from "../conversation.js";
import type { AgentStatus, SubAgentInfo } from "../agents/registry.js";
import type { AgentMessage } from "../agents/mailbox.js";
import { isIdle, isWorkDone, noteDelivery, noteInput, noteTurnEnd } from "./run-state.js";

const agent = (id: string, status: AgentStatus, unread = 0): SubAgentInfo =>
  ({ id, status, unread, prompt: "", model: "m", startedAt: "", controller: new AbortController(), messages: [] }) as unknown as SubAgentInfo;

const withAgent = (info: SubAgentInfo): Conversation => {
  const conversation = new Conversation("s");
  conversation.agents.set(info.id, info);
  return conversation;
};

test("an empty conversation is idle", () => {
  assert.equal(isIdle(new Conversation("s")), true);
});

test("not idle with a turn in progress", () => {
  const conversation = new Conversation("s");
  conversation.turn = new AbortController();
  assert.equal(isIdle(conversation), false);
});

test("not idle with a queued input", () => {
  const conversation = new Conversation("s");
  conversation.webInputs.push("hello");
  assert.equal(isIdle(conversation), false);
});

test("not idle with backlogged messages", () => {
  const conversation = new Conversation("s");
  conversation.backlog.push({ role: "user", content: "x" });
  assert.equal(isIdle(conversation), false);
});

test("not idle with a pending approval", () => {
  const conversation = new Conversation("s");
  conversation.pending.push({ id: 1, request: {}, resolve: () => {} } as any);
  assert.equal(isIdle(conversation), false);
});

test("not idle with a pending question", () => {
  const conversation = new Conversation("s");
  conversation.questions.push({ id: 1, agentId: "agent-1", resolve: () => {} } as any);
  assert.equal(isIdle(conversation), false);
});

test("not idle with a sub-agent running or waiting for instructions", () => {
  assert.equal(isIdle(withAgent(agent("agent-1", "running"))), false);
  assert.equal(isIdle(withAgent(agent("agent-1", "idle"))), false);
});

test("not idle with a finished sub-agent whose message is unread", () => {
  assert.equal(isIdle(withAgent(agent("agent-1", "finished", 1))), false);
  assert.equal(isIdle(withAgent(agent("agent-1", "error", 2))), false);
  assert.equal(isIdle(withAgent(agent("agent-1", "killed", 1))), false);
});

test("idle with finished sub-agents and all messages read", () => {
  const conversation = withAgent(agent("agent-1", "finished"));
  conversation.agents.set("agent-2", agent("agent-2", "error"));
  conversation.agents.set("agent-3", agent("agent-3", "killed"));
  assert.equal(isIdle(conversation), true);
});

test("a single active sub-agent among many finished ones is enough to not be idle", () => {
  const conversation = withAgent(agent("agent-1", "finished"));
  conversation.agents.set("agent-2", agent("agent-2", "running"));
  assert.equal(isIdle(conversation), false);
});

const scheduled = (...agents: SubAgentInfo[]): Conversation => {
  const conversation = new Conversation("s");
  for (const info of agents) conversation.agents.set(info.id, info);
  conversation.scheduled = { autoDestroy: false, started: false, delivered: false, complete: false, text: "" };
  noteInput(conversation);
  return conversation;
};
const from = (id: string) => [{ from: id }] as AgentMessage[];
const ids = (conversation: Conversation) => new Set(conversation.agents.keys());
const done = (conversation: Conversation) => isWorkDone(conversation, conversation.scheduled!);

test("a run without sub-agents ends with the first turn", () => {
  const conversation = scheduled();
  assert.equal(done(conversation), false);
  noteTurnEnd(conversation, ids(conversation), "ok", "result");
  assert.equal(done(conversation), true);
  assert.equal(conversation.scheduled!.complete, true);
  assert.equal(conversation.scheduled!.text, "result");
});

test("if the user writes while a sub-agent works, the result stays the schedule's", () => {
  const worker = agent("a", "running");
  const conversation = scheduled(worker);
  noteTurnEnd(conversation, ids(conversation), "ok", "started a");
  noteInput(conversation);
  noteTurnEnd(conversation, ids(conversation), "ok", "reply to the user");
  assert.equal(done(conversation), false);
  assert.equal(conversation.scheduled!.text, "started a");

  worker.status = "finished";
  noteDelivery(conversation, from("a"));
  noteTurnEnd(conversation, ids(conversation), "ok", "real result");
  assert.equal(done(conversation), true);
  assert.equal(conversation.scheduled!.text, "real result");
});

test("agents started from the user's chat do not count for the schedule", () => {
  const worker = agent("a", "running");
  const conversation = scheduled(worker);
  noteTurnEnd(conversation, ids(conversation), "ok", "waiting");
  noteInput(conversation);
  const before = ids(conversation);
  conversation.agents.set("b", agent("b", "running"));
  noteTurnEnd(conversation, before, "ok", "chat");
  noteDelivery(conversation, from("b"));
  noteTurnEnd(conversation, ids(conversation), "ok", "chat about b");
  assert.equal(conversation.scheduled!.text, "waiting");
  worker.status = "finished";
  assert.equal(done(conversation), true);
});

test("an agent started while processing an awaited result is part of the schedule", () => {
  const first = agent("a", "running");
  const conversation = scheduled(first);
  noteTurnEnd(conversation, ids(conversation), "ok", "waiting");
  noteInput(conversation);
  first.status = "finished";
  noteDelivery(conversation, from("a"));
  const before = ids(conversation);
  const second = agent("b", "running");
  conversation.agents.set("b", second);
  noteTurnEnd(conversation, before, "ok", "now starting b");
  assert.equal(done(conversation), false);
  second.status = "finished";
  noteDelivery(conversation, from("b"));
  noteTurnEnd(conversation, ids(conversation), "ok", "final");
  assert.equal(done(conversation), true);
  assert.equal(conversation.scheduled!.text, "final");
});

test("a tab closed mid-turn counts as stopped, closed after the end does not", () => {
  const during = scheduled();
  during.closed = true;
  noteTurnEnd(during, ids(during), "ok", "");
  assert.equal(during.scheduled!.outcome, "stopped");
  assert.equal(during.scheduled!.complete, false);

  const after = scheduled();
  noteTurnEnd(after, ids(after), "ok", "done");
  after.closed = true;
  assert.equal(after.scheduled!.outcome, "ok");
  assert.equal(after.scheduled!.complete, true);
});
