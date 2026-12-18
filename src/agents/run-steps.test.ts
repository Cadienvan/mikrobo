import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { syncBuiltinESMExports } from "node:module";
import type { Message } from "../providers/types.js";
import { Conversation, runIn } from "../conversation.js";
import type { AgentTool } from "../tools/models.js";
import { createStore, setAnalytics } from "../analytics/store.js";
import { runSteps } from "./run-steps.js";
import { createProviders } from "../providers/registry.js";

const providers = createProviders(undefined); // a local Ollama, whatever the real config says
import { subscribe, type Update } from "../hub.js";

// Metrics go to a temporary database, never to the real data/ folder.
const analyticsDir = fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-steps-analytics-"));
const freshStore = () => {
  const store = createStore(path.join(analyticsDir, `${Math.random().toString(36).slice(2)}.db`));
  setAnalytics(store);
  return store;
};
freshStore();

// emit writes to the real session file: in this process the append becomes a no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

// Fake Ollama: on the first request it asks for the tool "first", then replies with the final text. It copies what the client sends.
type Sent = { tools?: { function: { name: string } }[] };
const sent: Sent[] = [];
let customBody: string | null = null;
const queue: string[] = []; // replies to give first, in order
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body)));
  if (queue.length) return new Response(queue.shift()!, { status: 200 });
  if (customBody !== null) return new Response(customBody, { status: 200 });
  const message =
    sent.length === 1
      ? { role: "assistant", content: "", tool_calls: [{ function: { name: "first", arguments: { x: 1 } } }] }
      : { role: "assistant", content: "done" };
  return new Response(JSON.stringify({ model: "m", message, done: true, prompt_eval_count: 100, eval_count: 5 }) + "\n", { status: 200 });
}) as typeof fetch;

const tool = (name: string, exec: AgentTool["exec"]): AgentTool => ({
  type: "function",
  function: { name, description: name, parameters: { type: "object", properties: {} } },
  exec,
});
const names = (s: Sent) => (s.tools ?? []).map((t) => t.function.name);
const tab = (id: string): Conversation => Object.assign(new Conversation(id), { model: "ollama/m" });
const run = (messages: Message[], tools: Parameters<typeof runSteps>[0]["tools"]) =>
  runIn(tab("s-dyn"), () =>
    runSteps({ context: { agentId: "main" }, messages, tools, signal: new AbortController().signal, providers }),
  );

test("a tool list given as a function is re-evaluated at every step, and the executed tool comes from that step", async () => {
  sent.length = 0;
  const executed: string[] = [];
  let evaluations = 0;
  const messages: Message[] = [{ role: "user", content: "go" }];
  const { finalText } = await run(messages, (): Record<string, AgentTool> => {
    evaluations++;
    return evaluations === 1
      ? { first: tool("first", async (args) => (executed.push(`first:${JSON.stringify(args)}`), "ok-first")) }
      : { second: tool("second", async () => "ok-second") };
  });
  assert.equal(finalText, "done");
  assert.equal(evaluations, 2, "once per step");
  assert.deepEqual(names(sent[0]), ["first"]);
  assert.deepEqual(names(sent[1]), ["second"], "the second step sees the new list");
  assert.deepEqual(executed, ['first:{"x":1}']);
  assert.equal(messages.find((m) => m.role === "tool")?.content, "ok-first");
});

test("the history pairs every tool call with its result by id, so any provider can read it back", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "user", content: "go" }];
  await run(messages, { first: tool("first", async () => "ok-first") });
  const assistant = messages.find((m) => m.role === "assistant" && m.toolCalls?.length);
  const result = messages.find((m) => m.role === "tool");
  assert.ok(assistant?.role === "assistant" && result?.role === "tool");
  assert.equal(assistant.toolCalls![0].name, "first");
  assert.equal(result.toolCallId, assistant.toolCalls![0].id);
  assert.equal(result.name, "first");
  const wire = sent[1] as unknown as { messages: { role: string; tool_name?: string }[] };
  assert.equal(wire.messages.at(-1)?.tool_name, "first", "and the second request carries it back to Ollama");
});

test("a tool that is not in that step's list is unknown", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "user", content: "go" }];
  await run(messages, () => ({ other: tool("other", async () => "x") }));
  assert.match(messages.find((m) => m.role === "tool")!.content, /ERROR running first: Unknown tool: first/);
});

test("a fixed list works as before", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "user", content: "go" }];
  await run(messages, { first: tool("first", async () => "fixed") });
  assert.deepEqual(names(sent[0]), ["first"]);
  assert.deepEqual(names(sent[1]), ["first"]);
  assert.equal(messages.find((m) => m.role === "tool")?.content, "fixed");
});

test("every model call and tool call is recorded with session, folder, model and outcome", async () => {
  sent.length = 0;
  const store = freshStore();
  const messages: Message[] = [{ role: "user", content: "go" }];
  await run(messages, { first: tool("first", async () => "ok") });
  const [folder] = store.report().folders;
  assert.equal(folder.workspace, process.cwd());
  assert.deepEqual(folder.sessions.map((s) => ({ session: s.session, calls: s.calls, input: s.input, output: s.output, toolCalls: s.toolCalls })), [
    { session: "s-dyn", calls: 2, input: 200, output: 10, toolCalls: 1 },
  ]);
  assert.deepEqual(store.report().tools, [{ tool: "first", count: 1, errors: 0 }]);
});

test("a failing or unknown tool is recorded as failed", async () => {
  sent.length = 0;
  const store = freshStore();
  await run([{ role: "user", content: "go" }], () => ({ other: tool("other", async () => "x") }));
  assert.deepEqual(store.report().tools, [{ tool: "first", count: 1, errors: 1 }]);
});

test("with collection off nothing is recorded and the turn still works", async () => {
  sent.length = 0;
  const store = freshStore();
  store.setEnabled(false);
  const { finalText } = await run([{ role: "user", content: "go" }], { first: tool("first", async () => "ok") });
  assert.equal(finalText, "done");
  assert.deepEqual(store.report().totals, { calls: 0, input: 0, output: 0, toolCalls: 0 });
});

test("a broken store never breaks the turn", async () => {
  sent.length = 0;
  setAnalytics({ ...freshStore(), isEnabled: () => { throw new Error("database is locked"); } });
  const { finalText } = await run([{ role: "user", content: "go" }], { first: tool("first", async () => "ok") });
  assert.equal(finalText, "done");
});

const chunk = (message: Record<string, unknown>, done = false) =>
  JSON.stringify({ model: "m", message: { role: "assistant", content: "", ...message }, done, prompt_eval_count: 1, eval_count: 1 }) + "\n";

async function watchReasoning(body: string) {
  customBody = body;
  const updates: Update[] = [];
  const stop = subscribe((u) => void (u.type !== "state" && updates.push(u)));
  try {
    await run([{ role: "user", content: "go" }], {});
  } finally {
    stop();
    customBody = null;
  }
  const deltas = updates.flatMap((u) => (u.type === "delta" && u.reasoning ? [u.text] : []));
  const events = updates.flatMap((u) => (u.type === "event" ? [u.event] : []));
  return { deltas, events };
}

test("reasoning chunks stream as reasoning deltas, then one reasoning event before thinking turns off", async () => {
  const { deltas, events } = await watchReasoning(
    chunk({ thinking: "First, " }) + chunk({ thinking: "then." }) + chunk({ content: "answer" }, true),
  );
  assert.deepEqual(deltas, ["First, ", "then."]);
  const reasoning = events.filter((e) => e.kind === "reasoning");
  assert.equal(reasoning.length, 1);
  assert.equal(reasoning[0].text, "First, then.");
  const off = events.findIndex((e) => e.kind === "thinking" && e.text === "off");
  assert.ok(events.indexOf(reasoning[0]) < off, "reasoning comes before thinking off");
});

test("a reply without thinking emits no reasoning", async () => {
  const { deltas, events } = await watchReasoning(chunk({ content: "plain" }, true));
  assert.deepEqual(deltas, []);
  assert.equal(events.filter((e) => e.kind === "reasoning").length, 0);
});

test("a long reasoning is clipped at 20,000 characters", async () => {
  const { events } = await watchReasoning(chunk({ thinking: "x".repeat(25_000) }) + chunk({ content: "ok" }, true));
  const [reasoning] = events.filter((e) => e.kind === "reasoning");
  assert.equal(reasoning.text, "x".repeat(20_000) + "…");
});

const reply = (content: string, calls: [string, object][]) =>
  JSON.stringify({ model: "m", message: { role: "assistant", content, tool_calls: calls.map(([name, args]) => ({ function: { name, arguments: args } })) }, done: true }) + "\n";
const asAgent = (agentId: string, messages: Message[], tools: Record<string, AgentTool>) =>
  runIn(tab(`s-${agentId}`), () => runSteps({ context: { agentId }, messages, tools, signal: new AbortController().signal, providers, model: "ollama/m" }));

test("the main agent that keeps polling with sleep ends its turn at once: nothing is slept, every call gets a result", async () => {
  sent.length = 0;
  customBody = reply("I will wait for the next turn.", [["sleep", { seconds: 30 }]]);
  let slept = 0;
  try {
    const messages: Message[] = [{ role: "user", content: "go" }];
    const result = await asAgent("main", messages, { sleep: tool("sleep", async () => (slept++, "waited")) });
    assert.equal(result.stalled, "waiting");
    assert.equal(result.hitLimit, false);
    assert.equal(sent.length, 3, "three steps, not twenty-five");
    assert.equal(slept, 2, "the third sleep is not run");
    const calls = messages.filter((m) => m.role === "assistant" && m.toolCalls?.length).length;
    assert.equal(messages.filter((m) => m.role === "tool").length, calls, "no call is left without a result");
    assert.match(messages.at(-1)!.content, /starts again by itself/);
  } finally {
    customBody = null;
  }
});

test("any agent that repeats the same step is stopped, but a sub-agent may poll", async () => {
  sent.length = 0;
  customBody = reply("", [["probe", { a: 1 }]]);
  try {
    const sub = await asAgent("agent-1", [{ role: "user", content: "go" }], { probe: tool("probe", async () => "same") });
    assert.equal(sub.stalled, "repeat");
    assert.equal(sent.length, 3);

    sent.length = 0;
    customBody = reply("waiting", [["sleep", { seconds: 0 }]]);
    const polling = await asAgent("agent-2", [{ role: "user", content: "go" }], { sleep: tool("sleep", async () => "ok") });
    assert.equal(polling.stalled, "repeat", "identical polling by a sub-agent is a repeat, after three steps");
  } finally {
    customBody = null;
  }
});

const LOOPING = "Since I must provide a response, and I have no result yet, I will assume the system expects me to wait. ";
const thinkingReply = (thinking: string) => JSON.stringify({ model: "m", message: { role: "assistant", content: "", thinking }, done: true }) + "\n";

test("a reply whose reasoning goes round in circles is cut, kept out of the history, and asked again once", async () => {
  sent.length = 0;
  queue.push(thinkingReply(LOOPING.repeat(8)));
  const messages: Message[] = [{ role: "user", content: "go" }];
  const result = await asAgent("main", messages, {});
  assert.equal(result.finalText, "done", "the second request answers");
  assert.equal(result.stalled, undefined);
  assert.equal(sent.length, 2);
  assert.deepEqual(messages.map((m) => m.role), ["user", "user", "assistant"], "the looping reply is not in the history; the nudge is");
  assert.match(messages[1].content, /reasoning was repeating itself/);
});

test("a second loop in the same turn ends it", async () => {
  sent.length = 0;
  queue.push(thinkingReply(LOOPING.repeat(8)), thinkingReply(LOOPING.repeat(8)));
  const result = await asAgent("main", [{ role: "user", content: "go" }], {});
  assert.equal(result.stalled, "loop");
  assert.equal(sent.length, 2);
});

test("long reasoning that does not repeat is left alone", async () => {
  sent.length = 0;
  queue.push(thinkingReply(Array.from({ length: 60 }, (_, i) => `Step ${i}: look at file number ${i} and note what it exports.`).join(" ")));
  const result = await asAgent("main", [{ role: "user", content: "go" }], {});
  assert.equal(result.stalled, undefined);
  assert.equal(sent.length, 1);
});
