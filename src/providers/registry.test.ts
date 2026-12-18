import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProvider, parseProviders } from "./config.js";
import { splitRef } from "./ref.js";
import { createProviders, locate, resolveTarget } from "./registry.js";

test("a fresh install (no providers in the file) assumes a local Ollama", () => {
  const providers = createProviders(undefined);
  assert.deepEqual([...providers.keys()], ["ollama"]);
  assert.equal(providers.get("ollama")!.baseUrl, "http://127.0.0.1:11434");
});

test("a file that lists providers uses exactly those: Ollama is not added behind its back", () => {
  assert.deepEqual([...createProviders({ other: { type: "ollama", baseUrl: "http://box:11434" } }).keys()], ["other"]);
  assert.deepEqual([...createProviders({}).keys()], []);
});

test("a name with a provider prefix goes to that provider, one without goes to Ollama, and slashes in the name survive", () => {
  const ids = ["ollama", "box"];
  assert.deepEqual(splitRef("box/llama3:8b", ids), { provider: "box", model: "llama3:8b" });
  assert.deepEqual(splitRef("llama3:8b", ids), { provider: "ollama", model: "llama3:8b" });
  assert.deepEqual(splitRef("hf.co/org/model:q4", ids), { provider: "ollama", model: "hf.co/org/model:q4" });
  assert.deepEqual(splitRef("box/org/model", ids), { provider: "box", model: "org/model" });
  assert.equal(splitRef("llama3", ["box"]), undefined, "no Ollama configured: a bare name belongs to nobody");
  assert.equal(splitRef("", ids), undefined);
});

test("locate gives the full name, resolveTarget explains what is wrong", () => {
  const providers = createProviders({ ollama: { type: "ollama" }, box: { type: "ollama", baseUrl: "http://box:11434" } });
  assert.equal(locate("llama3", providers)?.ref, "ollama/llama3");
  assert.equal(locate("box/llama3", providers)?.provider.id, "box");
  const none = createProviders({ box: { type: "ollama" } });
  assert.throws(() => resolveTarget("llama3", none), /No provider for the model "llama3" \(providers: box\)/);
});

test("parseProvider accepts a valid entry and refuses every malformed field", () => {
  assert.deepEqual(parseProvider({ type: "openai", baseUrl: "https://api.example.com/v1", apiKey: { env: "KEY" }, models: ["a"], contextWindow: 1000 }), {
    type: "openai",
    baseUrl: "https://api.example.com/v1",
    apiKey: { env: "KEY" },
    models: ["a"],
    contextWindow: 1000,
  });
  assert.deepEqual(parseProvider({ type: "anthropic", apiKey: "sk-literal" }), { type: "anthropic", apiKey: "sk-literal" });
  for (const bad of [
    null,
    "ollama",
    { type: "gemini" },
    { type: "openai", baseUrl: "ftp://x" },
    { type: "openai", baseUrl: "not a url" },
    { type: "openai", apiKey: 5 },
    { type: "openai", apiKey: { env: "" } },
    { type: "openai", models: "a" },
    { type: "openai", models: [1] },
    { type: "openai", contextWindow: 0 },
    { type: "openai", contextWindow: 1.5 },
  ]) {
    assert.equal(parseProvider(bad), null, JSON.stringify(bad));
  }
});

test("parseProviders drops invalid entries and ids that cannot be a prefix", () => {
  assert.equal(parseProviders(undefined), undefined);
  assert.equal(parseProviders([]), undefined);
  assert.deepEqual(Object.keys(parseProviders({ good: { type: "ollama" }, "Bad Id": { type: "ollama" }, "a.b": { type: "ollama" }, broken: { type: "x" } })!), ["good"]);
});
