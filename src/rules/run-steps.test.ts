import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import type { Message } from "../providers/types.js";
import { registerSubAgent } from "../agents/registry.js";
import { Conversation, runIn } from "../conversation.js";

// emit writes to the real session file: in this process (one test = one process) the append becomes a no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

// Fake Ollama response: one NDJSON line with the final answer, plus a copy of what the client sent.
const sent: { messages: Message[] }[] = [];
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body)));
  const line = JSON.stringify({ model: "m", message: { role: "assistant", content: "done" }, done: true });
  return new Response(line + "\n", { status: 200 });
}) as typeof fetch;

// The workspace is fixed when paths.ts is imported: change directory before loading the rest.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-steps-")));
fs.writeFileSync(path.join(ws, "MIKROBO.md"), "RULE-ONE");
process.chdir(ws);
const { createStore, setAnalytics } = await import("../analytics/store.js");
setAnalytics(createStore(path.join(ws, "analytics.db")));
const { runSteps } = await import("../agents/run-steps.js");
const { createProviders } = await import("../providers/registry.js");

const run = (messages: Message[], systemPrompt?: string) =>
  runIn(Object.assign(new Conversation("s-steps"), { model: "ollama/m" }), () =>
    runSteps({ context: { agentId: "main" }, messages, tools: {}, signal: new AbortController().signal, systemPrompt, providers: createProviders(undefined) }),
  );

test("runSteps: the prompt sent to the model contains the base prompt and the rules", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "system", content: "BASE" }, { role: "user", content: "hello" }];
  const { finalText } = await run(messages, "BASE");
  assert.equal(finalText, "done");
  const system = sent[0].messages.filter((m) => m.role === "system");
  assert.equal(system.length, 1, "a single system message");
  assert.ok(system[0].content.startsWith("BASE") && system[0].content.includes("RULE-ONE"));
  assert.equal(messages[0].content, system[0].content, "updated in place");
});

test("runSteps: a change to the rule file applies from the next step, without restart", async () => {
  sent.length = 0;
  fs.writeFileSync(path.join(ws, "MIKROBO.md"), "RULE-TWO");
  const messages: Message[] = [{ role: "system", content: "BASE" }, { role: "user", content: "hello" }];
  await run(messages, "BASE");
  assert.ok(sent[0].messages[0].content.includes("RULE-TWO") && !sent[0].messages[0].content.includes("RULE-ONE"));
});

test("runSteps: without systemPrompt the first message is left alone", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "system", content: "BASE-ONLY" }, { role: "user", content: "hello" }];
  await run(messages);
  assert.equal(sent[0].messages[0].content, "BASE-ONLY");
});

test("runSteps: if the first message is not a system one it is not overwritten", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "user", content: "hello" }];
  await run(messages, "BASE");
  assert.equal(sent[0].messages[0].content, "hello");
  assert.equal(sent[0].messages.filter((m) => m.role === "system").length, 0);
});

test("registerSubAgent: each sub-agent starts with its own empty set of seen rules", () => {
  runIn(new Conversation("s-reg"), () => {
    const a = registerSubAgent({ prompt: "p", model: "m" });
    const b = registerSubAgent({ prompt: "p", model: "m" });
    assert.equal(a.rulesSeen.size, 0);
    assert.notEqual(a.rulesSeen, b.rulesSeen);
  });
});
