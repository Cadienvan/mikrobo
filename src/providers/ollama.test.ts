import { test } from "node:test";
import assert from "node:assert/strict";
import { ollamaProvider } from "./ollama.js";
import { fakeServer, json, lines } from "./fake-server.js";
import type { ChatChunk, ChatRequest } from "./types.js";

const collect = async (source: AsyncIterable<ChatChunk>): Promise<ChatChunk[]> => {
  const out: ChatChunk[] = [];
  for await (const chunk of source) out.push(chunk);
  return out;
};
const base = (patch: Partial<ChatRequest> = {}): ChatRequest => ({
  model: "m",
  messages: [{ role: "user", content: "hi" }],
  tools: [],
  signal: new AbortController().signal,
  ...patch,
});
const reply = (message: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ model: "m", message: { role: "assistant", content: "", ...message }, done: false, ...extra });

test("chat streams thinking, text, tool calls and usage in the order Ollama sends them", async () => {
  const server = await fakeServer((_, res) =>
    lines(res, [
      reply({ thinking: "hmm" }),
      reply({ content: "Hel" }),
      reply({ content: "lo", tool_calls: [{ function: { name: "read_file", arguments: { path: "a" } } }] }),
      reply({}, { done: true, prompt_eval_count: 12, eval_count: 3 }),
    ]),
  );
  try {
    const chunks = await collect(ollamaProvider("ollama", { baseUrl: server.url }).chat(base()));
    assert.deepEqual(chunks.map((c) => c.type), ["thinking", "text", "tool_call", "text", "usage"]);
    const call = chunks.find((c) => c.type === "tool_call");
    assert.ok(call?.type === "tool_call" && call.call.name === "read_file" && call.call.id.startsWith("call_"));
    assert.deepEqual(call.call.arguments, { path: "a" });
    assert.deepEqual(chunks.at(-1), { type: "usage", input: 12, output: 3 });
  } finally {
    await server.close();
  }
});

test("two tool calls get two different ids", async () => {
  const same = { function: { name: "t", arguments: {} } };
  const server = await fakeServer((_, res) => lines(res, [reply({ tool_calls: [same, same] }, { done: true })]));
  try {
    const calls = (await collect(ollamaProvider("ollama", { baseUrl: server.url }).chat(base()))).flatMap((c) => (c.type === "tool_call" ? [c.call.id] : []));
    assert.equal(calls.length, 2);
    assert.notEqual(calls[0], calls[1]);
  } finally {
    await server.close();
  }
});

test("the request carries the history in Ollama's format, the tools, the context window and a low temperature", async () => {
  const server = await fakeServer((_, res) => lines(res, [reply({}, { done: true })]));
  try {
    const tool = { type: "function" as const, function: { name: "t", description: "d", parameters: { type: "object" as const, properties: {} } } };
    await collect(
      ollamaProvider("ollama", { baseUrl: server.url + "/" }).chat(
        base({
          tools: [tool],
          messages: [
            { role: "system", content: "S" },
            { role: "user", content: "U" },
            { role: "assistant", content: "", thinking: "T", toolCalls: [{ id: "call_1", name: "t", arguments: { x: 1 } }] },
            { role: "tool", content: "R", toolCallId: "call_1", name: "t" },
          ],
        }),
      ),
    );
    const [{ url, body }] = server.seen;
    assert.equal(url, "/api/chat", "a trailing slash in baseUrl is not doubled");
    assert.deepEqual(body.messages, [
      { role: "system", content: "S" },
      { role: "user", content: "U" },
      { role: "assistant", content: "", thinking: "T", tool_calls: [{ function: { name: "t", arguments: { x: 1 } } }] },
      { role: "tool", content: "R", tool_name: "t" },
    ]);
    assert.deepEqual(body.tools, [tool]);
    assert.equal(body.stream, true);
    assert.equal(body.options.num_ctx, 131072);
    assert.equal(body.options.temperature, 0.1);
    assert.equal("think" in body, false, "no effort: the model decides");
  } finally {
    await server.close();
  }
});

test("effort maps to Ollama's think: off is false, the levels are passed as they are", async () => {
  const server = await fakeServer((_, res) => lines(res, [reply({}, { done: true })]));
  try {
    const provider = ollamaProvider("ollama", { baseUrl: server.url });
    for (const effort of ["off", "low", "high"] as const) await collect(provider.chat(base({ effort })));
    assert.deepEqual(server.seen.map((s) => s.body.think), [false, "low", "high"]);
  } finally {
    await server.close();
  }
});

test("a model that does not support think is called again without it, and only for that error", async () => {
  const server = await fakeServer((seen, res) =>
    "think" in seen.body ? json(res, { error: '"m" does not support thinking' }, 400) : lines(res, [reply({ content: "ok" }, { done: true })]),
  );
  try {
    const chunks = await collect(ollamaProvider("ollama", { baseUrl: server.url }).chat(base({ effort: "high" })));
    assert.deepEqual(chunks, [{ type: "text", text: "ok" }]);
    assert.equal(server.seen.length, 2);
  } finally {
    await server.close();
  }

  const failing = await fakeServer((_, res) => json(res, { error: "model not found" }, 404));
  try {
    await assert.rejects(collect(ollamaProvider("ollama", { baseUrl: failing.url }).chat(base({ effort: "high" }))), /model not found \(HTTP 404\)/);
    assert.equal(failing.seen.length, 1, "no second attempt");
  } finally {
    await failing.close();
  }
});

test("an error sent in the middle of the stream is raised", async () => {
  const server = await fakeServer((_, res) => lines(res, [reply({ content: "a" }), { error: "out of memory" }]));
  try {
    await assert.rejects(collect(ollamaProvider("ollama", { baseUrl: server.url }).chat(base())), /ollama: out of memory/);
  } finally {
    await server.close();
  }
});

test("a server that is not running is reported by name and address, not as 'fetch failed'", async () => {
  const server = await fakeServer(() => {});
  const url = server.url;
  await server.close();
  await assert.rejects(collect(ollamaProvider("local", { baseUrl: url }).chat(base())), (err: Error) => err.message.startsWith(`local: cannot reach ${url} (`));
});

test("aborting stops the wait for a server that never answers", async () => {
  const server = await fakeServer(() => {}); // never replies
  try {
    const controller = new AbortController();
    const pending = collect(ollamaProvider("ollama", { baseUrl: server.url }).chat(base({ signal: controller.signal })));
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(pending, (err: Error) => err.name === "AbortError");
  } finally {
    await server.close();
  }
});

test("listModels keeps the models that use tools and says why the others cannot be used", async () => {
  const server = await fakeServer((seen, res) => {
    if (seen.url === "/api/tags") {
      return json(res, {
        models: [
          { name: "tools", capabilities: ["completion", "tools"] },
          { name: "plain", capabilities: ["completion"] },
          { name: "unknown" },
          { name: "gone:cloud", remote_host: "https://ollama.com", capabilities: ["tools"] },
        ],
      });
    }
    if (seen.body.model === "unknown") return json(res, { capabilities: ["tools"] });
    return json(res, { error: "this model has been retired" }, 410);
  });
  try {
    const listed = await ollamaProvider("ollama", { baseUrl: server.url }).listModels();
    assert.deepEqual(listed, [
      { name: "tools" },
      { name: "plain", issue: "no tools" },
      { name: "unknown" },
      { name: "gone:cloud", issue: "retired" },
    ]);
  } finally {
    await server.close();
  }
});

test("a provider on this machine is local, one elsewhere is remote", () => {
  assert.equal(ollamaProvider("a").remote, false);
  assert.equal(ollamaProvider("b", { baseUrl: "http://localhost:9999" }).remote, false);
  assert.equal(ollamaProvider("c", { baseUrl: "http://gpu-box.lan:11434" }).remote, true);
});

test("an API key goes out as a bearer token, and no key means no authorization header", async () => {
  const seen: (string | undefined)[] = [];
  const server = await fakeServer((req, res) => {
    seen.push(req.headers.authorization);
    lines(res, [reply({}, { done: true })]);
  });
  try {
    await collect(ollamaProvider("cloud", { baseUrl: server.url, apiKey: "sk-test" }).chat(base()));
    await collect(ollamaProvider("local", { baseUrl: server.url }).chat(base()));
    assert.deepEqual(seen, ["Bearer sk-test", undefined]);
  } finally {
    await server.close();
  }
});
