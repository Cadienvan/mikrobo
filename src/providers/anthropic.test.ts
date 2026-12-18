import { test } from "node:test";
import assert from "node:assert/strict";
import { anthropicProvider, toWire } from "./anthropic.js";
import { fakeServer, json, sse } from "./fake-server.js";
import type { ChatChunk, ChatRequest, ProviderConfig } from "./types.js";

const collect = async (source: AsyncIterable<ChatChunk>): Promise<ChatChunk[]> => {
  const out: ChatChunk[] = [];
  for await (const chunk of source) out.push(chunk);
  return out;
};
const request = (patch: Partial<ChatRequest> = {}): ChatRequest => ({
  model: "claude-x",
  messages: [{ role: "user", content: "hi" }],
  tools: [],
  signal: new AbortController().signal,
  ...patch,
});
const provider = (url: string, config: Partial<ProviderConfig> = {}) => anthropicProvider("anthropic", { type: "anthropic", baseUrl: url, ...config });
const ev = (data: Record<string, unknown>) => ({ event: String(data.type), data });
const start = (usage: Record<string, number> = { input_tokens: 10, output_tokens: 1 }) => ev({ type: "message_start", message: { usage } });
const block = (index: number, content_block: Record<string, unknown>) => ev({ type: "content_block_start", index, content_block });
const delta = (index: number, d: Record<string, unknown>) => ev({ type: "content_block_delta", index, delta: d });
const stop = (index: number) => ev({ type: "content_block_stop", index });
const end = (output: number, stop_reason = "end_turn") => [ev({ type: "message_delta", delta: { stop_reason }, usage: { output_tokens: output } }), ev({ type: "message_stop" })];
const reject = (res: Parameters<typeof json>[0], message: string) => json(res, { type: "error", error: { type: "invalid_request_error", message } }, 400);

test("chat streams thinking with its signature, text, a tool call and the usage", async () => {
  const server = await fakeServer((_, res) =>
    sse(res, [
      start({ input_tokens: 5, cache_creation_input_tokens: 3, cache_read_input_tokens: 2, output_tokens: 1 }),
      ev({ type: "ping" }),
      block(0, { type: "thinking", thinking: "" }),
      delta(0, { type: "thinking_delta", thinking: "let me " }),
      delta(0, { type: "thinking_delta", thinking: "see" }),
      delta(0, { type: "signature_delta", signature: "SIG" }),
      stop(0),
      block(1, { type: "text", text: "" }),
      delta(1, { type: "text_delta", text: "Hel" }),
      delta(1, { type: "text_delta", text: "lo" }),
      stop(1),
      block(2, { type: "tool_use", id: "toolu_1", name: "read_file", input: {} }),
      delta(2, { type: "input_json_delta", partial_json: '{"pa' }),
      delta(2, { type: "input_json_delta", partial_json: 'th":"a.ts"}' }),
      stop(2),
      ...end(42, "tool_use"),
    ]),
  );
  try {
    assert.deepEqual(await collect(provider(server.url).chat(request())), [
      { type: "thinking", text: "let me " },
      { type: "thinking", text: "see" },
      { type: "thinking_signature", signature: "SIG" },
      { type: "text", text: "Hel" },
      { type: "text", text: "lo" },
      { type: "tool_call", call: { id: "toolu_1", name: "read_file", arguments: { path: "a.ts" } } },
      { type: "usage", input: 10, output: 42 },
    ]);
  } finally {
    await server.close();
  }
});

test("a tool call without arguments, or with broken ones, gets an empty object", async () => {
  const server = await fakeServer((_, res) =>
    sse(res, [start(), block(0, { type: "tool_use", id: "a", name: "t" }), stop(0), block(1, { type: "tool_use", id: "b", name: "t" }), delta(1, { type: "input_json_delta", partial_json: "{broken" }), stop(1), ...end(1)]),
  );
  try {
    const args = (await collect(provider(server.url).chat(request()))).flatMap((c) => (c.type === "tool_call" ? [c.call.arguments] : []));
    assert.deepEqual(args, [{}, {}]);
  } finally {
    await server.close();
  }
});

test("the request: key and version headers, system apart, tools as input_schema, and the effort with adaptive thinking", async () => {
  const server = await fakeServer((_, res) => sse(res, [start(), ...end(1)]));
  try {
    const tool = { type: "function" as const, function: { name: "t", description: "d", parameters: { type: "object" as const, properties: { x: {} } } } };
    await collect(
      provider(server.url + "/v1/", { apiKey: "sk-ant-test" }).chat(
        request({ tools: [tool], effort: "high", messages: [{ role: "system", content: "S" }, { role: "user", content: "U" }] }),
      ),
    );
    const [seen] = server.seen;
    assert.equal(seen.url, "/v1/messages", "a base address that already ends in /v1 is not doubled");
    assert.equal(seen.headers["x-api-key"], "sk-ant-test");
    assert.equal(seen.headers["anthropic-version"], "2023-06-01");
    assert.equal(seen.headers.authorization, undefined);
    assert.equal(seen.body.system, "S");
    assert.deepEqual(seen.body.messages, [{ role: "user", content: [{ type: "text", text: "U" }] }]);
    assert.deepEqual(seen.body.tools, [{ name: "t", description: "d", input_schema: { type: "object", properties: { x: {} } } }]);
    assert.deepEqual(seen.body.thinking, { type: "adaptive", display: "summarized" });
    assert.deepEqual(seen.body.output_config, { effort: "high" });
    assert.equal(seen.body.stream, true);
    assert.ok(seen.body.max_tokens > 0);
    assert.equal(seen.body.temperature, undefined, "no temperature when thinking");
  } finally {
    await server.close();
  }
});

test("effort off sends no thinking and a low temperature", async () => {
  const server = await fakeServer((_, res) => sse(res, [start(), ...end(1)]));
  try {
    await collect(provider(server.url).chat(request({ effort: "off" })));
    const { body } = server.seen[0];
    assert.deepEqual([body.thinking, body.output_config, body.temperature], [undefined, undefined, 0.1]);
  } finally {
    await server.close();
  }
});

test("a server that does not take the effort still gets adaptive thinking; one that wants a budget gets one; one with no thinking gets none", async () => {
  const noEffort = await fakeServer((s, res) => (s.body.output_config ? reject(res, "output_config.effort: Extra inputs are not permitted") : sse(res, [start(), ...end(1)])));
  const budget = await fakeServer((s, res) => (s.body.thinking?.type === "adaptive" ? reject(res, "thinking.type: adaptive is not supported for this model") : sse(res, [start(), ...end(1)])));
  const none = await fakeServer((s, res) => (s.body.thinking ? reject(res, "thinking is not supported for this model") : sse(res, [start(), ...end(1)])));
  try {
    await collect(provider(noEffort.url).chat(request({ effort: "medium" })));
    assert.deepEqual([noEffort.seen.length, noEffort.seen[1].body.thinking?.type, noEffort.seen[1].body.output_config], [2, "adaptive", undefined]);

    await collect(provider(budget.url).chat(request({ effort: "low" })));
    assert.deepEqual(budget.seen.map((s) => s.body.thinking?.type), ["adaptive", "enabled"]);
    assert.equal(budget.seen[1].body.thinking.budget_tokens, 2048);
    assert.ok(budget.seen[1].body.thinking.budget_tokens < budget.seen[1].body.max_tokens);

    await collect(provider(none.url).chat(request({ effort: "high" })));
    assert.deepEqual(none.seen.map((s) => s.body.thinking?.type), ["adaptive", "enabled", undefined]);
    assert.equal(none.seen[2].body.temperature, 0.1);
  } finally {
    await Promise.all([noEffort.close(), budget.close(), none.close()]);
  }
});

test("an error that is not about thinking is raised at once", async () => {
  const server = await fakeServer((_, res) => json(res, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, 401));
  try {
    await assert.rejects(collect(provider(server.url).chat(request({ effort: "high" }))), /anthropic: invalid x-api-key \(HTTP 401\)/);
    assert.equal(server.seen.length, 1);
  } finally {
    await server.close();
  }
});

test("a 400 that is not about thinking is not retried with other settings", async () => {
  const server = await fakeServer((_, res) => reject(res, "max_tokens: 32000 > 8192, the maximum allowed for this model"));
  try {
    await assert.rejects(collect(provider(server.url).chat(request({ effort: "high" }))), /max_tokens/);
    assert.equal(server.seen.length, 1);
  } finally {
    await server.close();
  }
});

test("an error sent in the middle of the stream, and a refusal, are raised", async () => {
  const broken = await fakeServer((_, res) => sse(res, [start(), ev({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } })]));
  const refused = await fakeServer((_, res) => sse(res, [start(), ...end(1, "refusal")]));
  try {
    await assert.rejects(collect(provider(broken.url).chat(request())), /anthropic: Overloaded/);
    await assert.rejects(collect(provider(refused.url).chat(request())), /declined/);
  } finally {
    await Promise.all([broken.close(), refused.close()]);
  }
});

test("history: the system prompt moves out, tool results share one user turn, thinking keeps its signature and tool calls their ids", () => {
  const wire = toWire(
    [
      { role: "system", content: "S1" },
      { role: "user", content: "go" },
      { role: "assistant", content: "ok", thinking: "T", thinkingSignature: "SIG", toolCalls: [{ id: "a", name: "t", arguments: { x: 1 } }, { id: "b", name: "t", arguments: {} }] },
      { role: "tool", content: "RA", toolCallId: "a", name: "t" },
      { role: "tool", content: "", toolCallId: "b", name: "t" },
      { role: "user", content: "next" },
      { role: "system", content: "S2" },
    ],
    true,
  );
  assert.equal(wire.system, "S1\n\nS2");
  assert.deepEqual(wire.messages, [
    { role: "user", content: [{ type: "text", text: "go" }] },
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "T", signature: "SIG" },
        { type: "text", text: "ok" },
        { type: "tool_use", id: "a", name: "t", input: { x: 1 } },
        { type: "tool_use", id: "b", name: "t", input: {} },
      ],
    },
    {
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "a", content: "RA" },
        { type: "tool_result", tool_use_id: "b", content: "(no output)" },
        { type: "text", text: "next" },
      ],
    },
  ]);
});

test("thinking without a signature, or when thinking is not sent, stays out of the history", () => {
  const messages = [{ role: "assistant" as const, content: "a", thinking: "T", thinkingSignature: "SIG" }, { role: "assistant" as const, content: "b", thinking: "T" }];
  assert.deepEqual(toWire(messages, true).messages[0].content.map((b) => b.type), ["thinking", "text", "text"]);
  assert.deepEqual(toWire(messages, false).messages[0].content.map((b) => b.type), ["text", "text"]);
});

test("models are read page by page; the configured ones replace the call; a server without a list gives none", async () => {
  const pages = await fakeServer((s, res) => {
    const second = s.url.includes("after_id=m2");
    json(res, { data: second ? [{ id: "m3" }] : [{ id: "m1" }, { id: "m2" }], has_more: !second, last_id: second ? "m3" : "m2" });
  });
  const missing = await fakeServer((_, res) => json(res, { error: "not found" }, 404));
  try {
    assert.deepEqual(await provider(pages.url).listModels(), [{ name: "m1" }, { name: "m2" }, { name: "m3" }]);
    assert.deepEqual(await provider(pages.url, { models: ["x"] }).listModels(), [{ name: "x" }]);
    assert.equal(pages.seen.length, 2);
    assert.deepEqual(await provider(missing.url).listModels(), []);
  } finally {
    await Promise.all([pages.close(), missing.close()]);
  }
});

test("a key that comes from a missing variable is reported by name, and the address decides whether the provider is remote", async () => {
  const p = provider("http://127.0.0.1:9", { apiKey: { env: "MIKROBO_TEST_ANTHROPIC_KEY_NOT_SET" } });
  await assert.rejects(collect(p.chat(request())), /anthropic: the environment variable MIKROBO_TEST_ANTHROPIC_KEY_NOT_SET is not set/);
  assert.equal(p.remote, false);
  assert.equal(anthropicProvider("a", { type: "anthropic" }).remote, true);
  assert.equal(anthropicProvider("a", { type: "anthropic" }).baseUrl, "https://api.anthropic.com");
});
