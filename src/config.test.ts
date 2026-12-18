import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { loadConfig, setProviderConfig, setTierConfig, tierPreset } from "./config.js";

const temp = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-config-")));
const write = (content: unknown): string => {
  const file = path.join(temp(), "config.json");
  fs.writeFileSync(file, JSON.stringify(content));
  return file;
};
const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf-8"));

test("tiers with a provider come out as <provider>/<model>; providers is absent when the file has none", () => {
  const file = write({ models: { medium: { provider: "box", model: "llama3:8b", effort: "low" } } });
  assert.deepEqual(loadConfig(file), { models: { medium: { model: "ollama/box/llama3:8b", effort: "low" } } }, "box is not a configured provider: the name is Ollama's");
  const withProvider = write({ providers: { box: { type: "ollama", baseUrl: "http://box:11434" } }, models: { medium: { provider: "box", model: "llama3:8b" } } });
  assert.deepEqual(loadConfig(withProvider).models, { medium: { model: "box/llama3:8b" } });
});

test("a tier written with the bare name of an Ollama model is read with the provider added", () => {
  const file = write({ models: { high: "gemma3:4b", low: { model: "qwen3" } } });
  assert.deepEqual(loadConfig(file).models, { high: { model: "ollama/gemma3:4b" }, low: { model: "ollama/qwen3" } });
});

test("setTierConfig writes the provider next to the model, keeps everything else and leaves a private file", () => {
  const file = write({ providers: { box: { type: "ollama", baseUrl: "http://box:11434" } }, theme: "dark", models: { low: { provider: "box", model: "m" } } });
  fs.chmodSync(file, 0o644);
  setTierConfig("medium", { model: "box/llama3", effort: "high" }, file);
  setTierConfig("low", { effort: null }, file);
  assert.deepEqual(read(file), {
    providers: { box: { type: "ollama", baseUrl: "http://box:11434" } },
    theme: "dark",
    models: { low: { provider: "box", model: "m" }, medium: { provider: "box", model: "llama3", effort: "high" } },
  });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600, "API keys may be in there");
});

test("setTierConfig refuses a model whose provider does not exist, and writes nothing", () => {
  const file = write({ providers: { box: { type: "ollama" } }, models: {} });
  const before = fs.readFileSync(file, "utf-8");
  assert.throws(() => setTierConfig("high", { model: "llama3" }, file), /Unknown provider in llama3/);
  assert.equal(fs.readFileSync(file, "utf-8"), before);
});

test("setTierConfig creates the folder and the file when there is none yet, private to the user", () => {
  const dir = path.join(temp(), "nested", "mikrobo");
  const file = path.join(dir, "config.json");
  setTierConfig("medium", { model: "gemma3" }, file);
  assert.deepEqual(read(file), { models: { medium: { provider: "ollama", model: "gemma3" } } });
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test("setProviderConfig adds, replaces and removes a provider without touching the rest", () => {
  const file = write({ models: { medium: { provider: "ollama", model: "m" } }, mcpServers: { s: { command: "x" } } });
  setProviderConfig("openai", { type: "openai", apiKey: { env: "OPENAI_API_KEY" } }, file);
  assert.deepEqual(read(file).providers, { ollama: { type: "ollama" }, openai: { type: "openai", apiKey: { env: "OPENAI_API_KEY" } } }, "a file with no providers meant a local Ollama: it stays");
  setProviderConfig("ollama", { type: "ollama", baseUrl: "http://box:11434" }, file);
  assert.deepEqual(Object.keys(read(file).providers), ["ollama", "openai"]);
  assert.deepEqual(read(file).mcpServers, { s: { command: "x" } });
  setProviderConfig("openai", null, file);
  assert.deepEqual(read(file).providers, { ollama: { type: "ollama", baseUrl: "http://box:11434" } });
  assert.deepEqual(read(file).models, { medium: { provider: "ollama", model: "m" } });
});

test("a broken or missing file reads as the empty config and the next write starts clean", () => {
  const file = path.join(temp(), "config.json");
  assert.deepEqual(loadConfig(file), { models: {} });
  fs.writeFileSync(file, "{ broken");
  assert.deepEqual(loadConfig(file), { models: {} });
  setTierConfig("low", { model: "m" }, file);
  assert.deepEqual(read(file), { models: { low: { provider: "ollama", model: "m" } } });
});

test("tierPreset: a tier that has its own model keeps it, one that has none takes medium's model and effort", () => {
  const models = { medium: { model: "ollama/m", effort: "medium" as const }, low: { model: "ollama/s" } };
  assert.deepEqual(tierPreset(models, "low"), { model: "ollama/s" }, "its own effort is not borrowed: none means the model's default");
  assert.deepEqual(tierPreset(models, "high"), { model: "ollama/m", effort: "medium" });
  assert.deepEqual(tierPreset({ ...models, high: { effort: "high" } }, "high"), { model: "ollama/m", effort: "high" });
  assert.deepEqual(tierPreset(models, "medium"), models.medium);
  assert.equal(tierPreset({}, "high"), undefined, "nothing to fall back to");
  assert.deepEqual(tierPreset({ high: { effort: "low" } }, "high"), { effort: "low" }, "no medium: the tier as it is");
});
