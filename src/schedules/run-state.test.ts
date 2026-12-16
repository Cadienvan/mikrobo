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

test("una conversazione vuota è a riposo", () => {
  assert.equal(isIdle(new Conversation("s")), true);
});

test("non è a riposo con un turno in corso", () => {
  const conversation = new Conversation("s");
  conversation.turn = new AbortController();
  assert.equal(isIdle(conversation), false);
});

test("non è a riposo con un input in coda", () => {
  const conversation = new Conversation("s");
  conversation.webInputs.push("ciao");
  assert.equal(isIdle(conversation), false);
});

test("non è a riposo con messaggi in arretrato", () => {
  const conversation = new Conversation("s");
  conversation.backlog.push({ role: "user", content: "x" });
  assert.equal(isIdle(conversation), false);
});

test("non è a riposo con un'approvazione in attesa", () => {
  const conversation = new Conversation("s");
  conversation.pending.push({ id: 1, request: {}, resolve: () => {} } as any);
  assert.equal(isIdle(conversation), false);
});

test("non è a riposo con una domanda in attesa", () => {
  const conversation = new Conversation("s");
  conversation.questions.push({ id: 1, agentId: "agent-1", resolve: () => {} } as any);
  assert.equal(isIdle(conversation), false);
});

test("non è a riposo con un sub-agent in esecuzione o in attesa di istruzioni", () => {
  assert.equal(isIdle(withAgent(agent("agent-1", "running"))), false);
  assert.equal(isIdle(withAgent(agent("agent-1", "idle"))), false);
});

test("non è a riposo con un sub-agent concluso il cui messaggio non è stato letto", () => {
  assert.equal(isIdle(withAgent(agent("agent-1", "finished", 1))), false);
  assert.equal(isIdle(withAgent(agent("agent-1", "error", 2))), false);
  assert.equal(isIdle(withAgent(agent("agent-1", "killed", 1))), false);
});

test("è a riposo con sub-agent conclusi e messaggi tutti letti", () => {
  const conversation = withAgent(agent("agent-1", "finished"));
  conversation.agents.set("agent-2", agent("agent-2", "error"));
  conversation.agents.set("agent-3", agent("agent-3", "killed"));
  assert.equal(isIdle(conversation), true);
});

test("un solo sub-agent attivo tra molti conclusi basta a non essere a riposo", () => {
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

test("un'esecuzione senza sub-agent finisce con il primo turno", () => {
  const conversation = scheduled();
  assert.equal(done(conversation), false);
  noteTurnEnd(conversation, ids(conversation), "ok", "risultato");
  assert.equal(done(conversation), true);
  assert.equal(conversation.scheduled!.complete, true);
  assert.equal(conversation.scheduled!.text, "risultato");
});

test("se l'utente scrive mentre un sub-agent lavora, il risultato resta quello dello schedule", () => {
  const worker = agent("a", "running");
  const conversation = scheduled(worker);
  noteTurnEnd(conversation, ids(conversation), "ok", "ho avviato a");
  noteInput(conversation);
  noteTurnEnd(conversation, ids(conversation), "ok", "risposta all'utente");
  assert.equal(done(conversation), false);
  assert.equal(conversation.scheduled!.text, "ho avviato a");

  worker.status = "finished";
  noteDelivery(conversation, from("a"));
  noteTurnEnd(conversation, ids(conversation), "ok", "risultato vero");
  assert.equal(done(conversation), true);
  assert.equal(conversation.scheduled!.text, "risultato vero");
});

test("gli agenti avviati dalla chat dell'utente non contano per lo schedule", () => {
  const worker = agent("a", "running");
  const conversation = scheduled(worker);
  noteTurnEnd(conversation, ids(conversation), "ok", "attesa");
  noteInput(conversation);
  const before = ids(conversation);
  conversation.agents.set("b", agent("b", "running"));
  noteTurnEnd(conversation, before, "ok", "chat");
  noteDelivery(conversation, from("b"));
  noteTurnEnd(conversation, ids(conversation), "ok", "chat di b");
  assert.equal(conversation.scheduled!.text, "attesa");
  worker.status = "finished";
  assert.equal(done(conversation), true);
});

test("un agente avviato elaborando un risultato atteso fa parte dello schedule", () => {
  const first = agent("a", "running");
  const conversation = scheduled(first);
  noteTurnEnd(conversation, ids(conversation), "ok", "attesa");
  noteInput(conversation);
  first.status = "finished";
  noteDelivery(conversation, from("a"));
  const before = ids(conversation);
  const second = agent("b", "running");
  conversation.agents.set("b", second);
  noteTurnEnd(conversation, before, "ok", "ora parte b");
  assert.equal(done(conversation), false);
  second.status = "finished";
  noteDelivery(conversation, from("b"));
  noteTurnEnd(conversation, ids(conversation), "ok", "finale");
  assert.equal(done(conversation), true);
  assert.equal(conversation.scheduled!.text, "finale");
});

test("la tab chiusa a metà turno risulta interrotta, chiusa dopo la fine no", () => {
  const during = scheduled();
  during.closed = true;
  noteTurnEnd(during, ids(during), "ok", "");
  assert.equal(during.scheduled!.outcome, "stopped");
  assert.equal(during.scheduled!.complete, false);

  const after = scheduled();
  noteTurnEnd(after, ids(after), "ok", "fatto");
  after.closed = true;
  assert.equal(after.scheduled!.outcome, "ok");
  assert.equal(after.scheduled!.complete, true);
});
