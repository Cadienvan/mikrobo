import { test } from "node:test";
import assert from "node:assert/strict";
import { openaiProvider } from "./openai.js";
import { fakeServer, json, sse } from "./fake-server.js";
import type { ChatChunk, ChatRequest, ProviderConfig } from "./types.js";

const collect = async (source: AsyncIterable<ChatChunk>): Promise<ChatChunk[]> => {
  const out: ChatChunk[] = [];
  for await (const chunk of source) out.push(chunk);
  return out;
};
const request = (patch: Partial<ChatRequest> = {}): ChatRequest => ({
  model: "gpt-x",
  messages: [{ role: "user", content: "hi" }],
  tools: [],
  signal: new AbortController().signal,
  ...patch,
});
const chunk = (delta: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ data: { choices: [{ index: 0, delta }], ...extra } });
const DONE = { data: "[DONE]" };
const provider = (url: string, config: Partial<ProviderConfig> = {}) => openaiProvider("openai", { type: "openai", baseUrl: url, ...config });

test("chat streams text and reasoning, then the usage the server reports in the last chunk", async () => {
  const server = await fakeServer((_, res) =>
    sse(res, [
      chunk({ role: "assistant", content: "" }),
      chunk({ reasoning_content: "think " }),
      chunk({ reasoning: "more" }),
      chunk({ content: "Hel" }),
      chunk({ content: "lo" }),
      { data: { choices: [], usage: { prompt_tokens: 21, completion_tokens: 4 } } },
      DONE,
    ]),
  );
  try {
    assert.deepEqual(await collect(provider(server.url).chat(request())), [
      { type: "thinking", text: "think " },
      { type: "thinking", text: "more" },
      { type: "text", text: "Hel" },
      { type: "text", text: "lo" },
      { type: "usage", input: 21, output: 4 },
    ]);
  } finally {
    await server.close();
  }
});

test("tool calls arrive in fragments, by index: they are joined, ordered, and given an id when the server sends none", async () => {
  const server = await fakeServer((_, res) =>
    sse(res, [
      chunk({ tool_calls: [{ index: 0, id: "call_a", function: { name: "read_file", arguments: "" } }] }),
      chunk({ tool_calls: [{ index: 1, function: { name: "list_files", arguments: '{"pa' } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '{"path":' } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '"a.ts"}' } }, { index: 1, function: { arguments: 'th":"."}' } }] }),
      DONE,
    ]),
  );
  try {
    const calls = (await collect(provider(server.url).chat(request()))).flatMap((c) => (c.type === "tool_call" ? [c.call] : []));
    assert.deepEqual(calls.map((c) => [c.name, c.arguments]), [["read_file", { path: "a.ts" }], ["list_files", { path: "." }]]);
    assert.equal(calls[0].id, "call_a");
    assert.match(calls[1].id, /^call_[0-9a-f]{8}$/);
  } finally {
    await server.close();
  }
});

test("arguments that are not a JSON object become an empty object, so the tool can say what is missing", async () => {
  const server = await fakeServer((_, res) =>
    sse(res, [chunk({ tool_calls: [{ index: 0, id: "a", function: { name: "t", arguments: "{broken" } }, { index: 1, id: "b", function: { name: "t", arguments: "[1]" } }, { index: 2, id: "c", function: { name: "t" } }] }), DONE]),
  );
  try {
    const args = (await collect(provider(server.url).chat(request()))).flatMap((c) => (c.type === "tool_call" ? [c.call.arguments] : []));
    assert.deepEqual(args, [{}, {}, {}]);
  } finally {
    await server.close();
  }
});

test("the request: auth header, history in OpenAI's format, tools only when there are some, a low temperature", async () => {
  const server = await fakeServer((_, res) => sse(res, [DONE]));
  try {
    const tool = { type: "function" as const, function: { name: "t", description: "d", parameters: { type: "object" as const, properties: {} } } };
    await collect(
      provider(server.url + "/v1/", { apiKey: "sk-literal" }).chat(
        request({
          tools: [tool],
          messages: [
            { role: "system", content: "S" },
            { role: "user", content: "U" },
            { role: "assistant", content: "", thinking: "private", toolCalls: [{ id: "call_1", name: "t", arguments: { x: 1 } }] },
            { role: "tool", content: "R", toolCallId: "call_1", name: "t" },
          ],
        }),
      ),
    );
    await collect(provider(server.url).chat(request()));
    const [first, second] = server.seen;
    assert.equal(first.url, "/v1/chat/completions");
    assert.equal(first.headers.authorization, "Bearer sk-literal");
    assert.deepEqual(first.body.messages, [
      { role: "system", content: "S" },
      { role: "user", content: "U" },
      { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "t", arguments: '{"x":1}' } }] },
      { role: "tool", tool_call_id: "call_1", content: "R" },
    ]);
    assert.deepEqual(first.body.tools, [tool]);
    assert.equal(first.body.stream, true);
    assert.deepEqual(first.body.stream_options, { include_usage: true });
    assert.equal(first.body.temperature, 0.1);
    assert.equal("tools" in second.body, false, "an empty list is refused by the real API");
    assert.equal("authorization" in second.headers, false, "no key: no header (a local server)");
  } finally {
    await server.close();
  }
});

test("effort: low, medium and high become reasoning_effort and drop the temperature; off sends nothing", async () => {
  const server = await fakeServer((_, res) => sse(res, [DONE]));
  try {
    const p = provider(server.url);
    for (const effort of ["high", "low", "off", undefined] as const) await collect(p.chat(request({ effort })));
    assert.deepEqual(server.seen.map((s) => [s.body.reasoning_effort, s.body.temperature]), [["high", undefined], ["low", undefined], [undefined, 0.1], [undefined, 0.1]]);
  } finally {
    await server.close();
  }
});

test("a parameter the server rejects by name is dropped and the call repeated, one at a time", async () => {
  const server = await fakeServer((seen, res) => {
    if ("reasoning_effort" in seen.body) return json(res, { error: { message: "Unrecognized request argument supplied: reasoning_effort" } }, 400);
    if ("stream_options" in seen.body) return json(res, { error: { message: "stream_options is not supported" } }, 422);
    return sse(res, [chunk({ content: "ok" }), DONE]);
  });
  try {
    assert.deepEqual(await collect(provider(server.url).chat(request({ effort: "high" }))), [{ type: "text", text: "ok" }]);
    assert.deepEqual(server.seen.map((s) => ["reasoning_effort" in s.body, "stream_options" in s.body]), [[true, true], [false, true], [false, false]]);
  } finally {
    await server.close();
  }
});

test("an error that names no optional parameter, or is not a 400, is raised at once", async () => {
  for (const [status, message] of [[400, "context length exceeded"], [401, "Incorrect API key provided for temperature"], [429, "rate limit: reasoning_effort"], [500, "oops"]] as const) {
    const server = await fakeServer((_, res) => json(res, { error: { message } }, status));
    try {
      await assert.rejects(collect(provider(server.url).chat(request())), new RegExp(`openai: .*${message.split(":")[0].slice(0, 12)}.* \\(HTTP ${status}\\)`));
      assert.equal(server.seen.length, 1, `${status}: one call`);
    } finally {
      await server.close();
    }
  }
});

test("a key can come from an environment variable, read when the call is made; a missing one is explained", async () => {
  const server = await fakeServer((_, res) => sse(res, [DONE]));
  try {
    const p = provider(server.url, { apiKey: { env: "MIKROBO_TEST_OPENAI_KEY" } });
    delete process.env.MIKROBO_TEST_OPENAI_KEY;
    await assert.rejects(collect(p.chat(request())), /openai: the environment variable MIKROBO_TEST_OPENAI_KEY is not set/);
    assert.equal(server.seen.length, 0);
    process.env.MIKROBO_TEST_OPENAI_KEY = "from-env";
    await collect(p.chat(request()));
    assert.equal(server.seen[0].headers.authorization, "Bearer from-env");
  } finally {
    delete process.env.MIKROBO_TEST_OPENAI_KEY;
    await server.close();
  }
});

test("an error event in the middle of the stream is raised", async () => {
  const server = await fakeServer((_, res) => sse(res, [chunk({ content: "a" }), { data: { error: { message: "overloaded" } } }]));
  try {
    await assert.rejects(collect(provider(server.url).chat(request())), /openai: overloaded/);
  } finally {
    await server.close();
  }
});

test("listModels reads /models, marks what is not for chatting, and takes the user's list as it is when there is one", async () => {
  const server = await fakeServer((seen, res) =>
    json(res, { data: [{ id: "gpt-x" }, { id: "text-embedding-3-small" }, { id: "whisper-1" }, { id: "dall-e-3" }] }, seen.url === "/models" ? 200 : 404),
  );
  try {
    assert.deepEqual(await provider(server.url, { apiKey: "k" }).listModels(), [
      { name: "gpt-x" },
      { name: "text-embedding-3-small", issue: "not a chat model" },
      { name: "whisper-1", issue: "not a chat model" },
      { name: "dall-e-3", issue: "not a chat model" },
    ]);
    assert.equal(server.seen[0].headers.authorization, "Bearer k");
    assert.deepEqual(await provider(server.url, { models: ["mine"] }).listModels(), [{ name: "mine" }]);
    assert.equal(server.seen.length, 1, "no call when the user listed the models");
  } finally {
    await server.close();
  }
});

test("a server with no /models still answers: the list is empty, not an error; a refused key is an error", async () => {
  const none = await fakeServer((_, res) => json(res, { error: "not found" }, 404));
  const refused = await fakeServer((_, res) => json(res, { error: { message: "Incorrect API key" } }, 401));
  try {
    assert.deepEqual(await provider(none.url).listModels(), []);
    await assert.rejects(provider(refused.url).listModels(), /openai: Incorrect API key \(HTTP 401\)/);
  } finally {
    await none.close();
    await refused.close();
  }
});

test("the provider is local or remote by its address, and does not know the full list of models", () => {
  assert.equal(openaiProvider("a", { type: "openai" }).remote, true);
  assert.equal(openaiProvider("a", { type: "openai" }).baseUrl, "https://api.openai.com/v1");
  assert.equal(openaiProvider("b", { type: "openai", baseUrl: "http://localhost:1234/v1" }).remote, false);
  assert.equal(openaiProvider("c", { type: "openai" }).authoritativeCatalog, false);
});
