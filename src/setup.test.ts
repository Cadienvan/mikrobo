import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { loadConfig } from "./config.js";
import { fakeServer, json } from "./providers/fake-server.js";
import { describeSetup, needsSetup, removeProvider, saveProvider } from "./setup.js";

const dir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-setup-")));
const fileWith = (content: unknown): string => {
  const file = path.join(dir(), "config.json");
  fs.writeFileSync(file, JSON.stringify(content));
  return file;
};
const raw = (file: string) => JSON.parse(fs.readFileSync(file, "utf-8"));

test("needsSetup is true until the medium tier has a model, whatever the other tiers say", () => {
  assert.equal(needsSetup(loadConfig(fileWith({}))), true);
  assert.equal(needsSetup(loadConfig(fileWith({ models: { high: { model: "m" }, low: { model: "m" } } }))), true);
  assert.equal(needsSetup(loadConfig(fileWith({ models: { medium: { effort: "low" } } }))), true);
  assert.equal(needsSetup(loadConfig(fileWith({ models: { medium: { model: "m" } } }))), false);
});

test("saveProvider writes a provider, trims what was typed and keeps the file's other contents", () => {
  const file = fileWith({ models: { medium: { provider: "ollama", model: "m" } } });
  saveProvider({ id: " box ", type: "ollama", baseUrl: " http://box:11434 ", models: [" a ", "", "b"] }, file);
  assert.deepEqual(raw(file).providers, { ollama: { type: "ollama" }, box: { type: "ollama", baseUrl: "http://box:11434", models: ["a", "b"] } }, "adding the first provider keeps the implicit Ollama");
  assert.deepEqual(raw(file).models, { medium: { provider: "ollama", model: "m" } });
});

test("saveProvider refuses a bad name, an unknown type, a key given twice, a bad variable name and a bad address", () => {
  const file = fileWith({});
  const base = { id: "x", type: "ollama" };
  assert.throws(() => saveProvider({ ...base, id: "Has Space" }, file), /Invalid provider name/);
  assert.throws(() => saveProvider({ ...base, id: "a.b" }, file), /Invalid provider name/);
  assert.throws(() => saveProvider({ ...base, id: "a/b" }, file), /Invalid provider name/);
  assert.throws(() => saveProvider({ ...base, type: "gemini" }, file), /Unsupported provider type "gemini"/);
  assert.throws(() => saveProvider({ ...base, apiKey: "k", apiKeyEnv: "E" }, file), /not both/);
  assert.throws(() => saveProvider({ ...base, apiKeyEnv: "not a name" }, file), /not an environment variable name/);
  assert.throws(() => saveProvider({ ...base, baseUrl: "box:11434" }, file), /address must be an http or https URL/);
  assert.equal(fs.existsSync(file) && raw(file).providers, undefined, "nothing was written");
});

test("editing a provider without giving a key keeps the one it has; a new key or variable replaces it", () => {
  // The Ollama adapter ignores keys, but the setting is stored for the types that use it: the file is what is checked here.
  const file = fileWith({ providers: { box: { type: "ollama", apiKey: "OLD" } } });
  saveProvider({ id: "box", type: "ollama", baseUrl: "http://other:1" }, file);
  assert.deepEqual(raw(file).providers.box, { type: "ollama", baseUrl: "http://other:1", apiKey: "OLD" });
  saveProvider({ id: "box", type: "ollama", apiKeyEnv: "BOX_KEY" }, file);
  assert.deepEqual(raw(file).providers.box, { type: "ollama", apiKey: { env: "BOX_KEY" } });
  saveProvider({ id: "box", type: "ollama", apiKey: "NEW" }, file);
  assert.deepEqual(raw(file).providers.box, { type: "ollama", apiKey: "NEW" });
});

test("removeProvider refuses one that a tier uses, and one that does not exist", () => {
  const file = fileWith({ providers: { ollama: { type: "ollama" }, box: { type: "ollama" } }, models: { medium: { provider: "box", model: "m" }, low: { provider: "box", model: "s" } } });
  assert.throws(() => removeProvider("box", file), /medium and low tier uses a model from box/);
  assert.throws(() => removeProvider("nope", file), /No provider named "nope"/);
  removeProvider("ollama", file);
  assert.deepEqual(Object.keys(raw(file).providers), ["box"]);
});

test("a fresh install has an Ollama to remove, and removing it leaves no providers", () => {
  const file = fileWith({});
  removeProvider("ollama", file);
  assert.deepEqual(raw(file).providers, {});
});

test("describeSetup finds Ollama on its own, lists what can be used and suggests the only usable model", async () => {
  const server = await fakeServer((seen, res) => json(res, seen.url === "/api/tags" ? { models: [{ name: "only", capabilities: ["tools"] }, { name: "plain", capabilities: [] }] } : {}));
  try {
    const file = fileWith({ providers: { ollama: { type: "ollama", baseUrl: server.url } } });
    const view = await describeSetup(file);
    assert.equal(view.needed, true);
    assert.deepEqual(view.models.map((m) => [m.name, m.issue]), [["ollama/only", undefined], ["ollama/plain", "no tools"]]);
    assert.equal(view.suggested, "ollama/only");
    assert.deepEqual(view.providers.map((p) => [p.id, p.type, p.remote, p.usable, p.error, p.key]), [["ollama", "ollama", false, 1, undefined, "none"]]);

    const two = fileWith({ providers: { ollama: { type: "ollama", baseUrl: server.url }, other: { type: "ollama", baseUrl: server.url } } });
    assert.equal((await describeSetup(two)).suggested, undefined, "two usable models: no suggestion");
    const set = fileWith({ providers: { ollama: { type: "ollama", baseUrl: server.url } }, models: { medium: { provider: "ollama", model: "only" } } });
    const done = await describeSetup(set);
    assert.deepEqual([done.needed, done.suggested], [false, undefined]);
  } finally {
    await server.close();
  }
});

test("describeSetup reports a provider that does not answer, and never shows a key", async () => {
  const gone = await fakeServer(() => {});
  const url = gone.url;
  await gone.close();
  const file = fileWith({ providers: { saved: { type: "ollama", baseUrl: url, apiKey: "sk-SECRET" }, viaenv: { type: "ollama", baseUrl: url, apiKey: { env: "MIKROBO_TEST_KEY_NOT_SET" } } } });
  const view = await describeSetup(file);
  assert.equal(view.providers.length, 2);
  assert.match(view.providers[0].error!, new RegExp(`^saved: cannot reach ${url}`));
  assert.equal(view.providers[1].error, "viaenv: the environment variable MIKROBO_TEST_KEY_NOT_SET is not set");
  assert.deepEqual(view.providers.map((p) => [p.key, p.keyEnv, p.keyMissing]), [["saved", undefined, undefined], ["env", "MIKROBO_TEST_KEY_NOT_SET", true]]);
  assert.doesNotMatch(JSON.stringify(view), /SECRET/);
  assert.deepEqual(view.problems.map((p) => p.provider).sort(), ["saved", "viaenv"]);
});

test("a provider on another machine is marked remote", async () => {
  const view = await describeSetup(fileWith({ providers: { gpu: { type: "ollama", baseUrl: "http://gpu-box.invalid:11434" } } }));
  assert.equal(view.providers[0].remote, true);
});

test("a context window is saved with the provider, kept when editing without it, and refused when it is not a number", () => {
  const file = fileWith({});
  saveProvider({ id: "box", type: "openai", baseUrl: "http://box/v1", contextWindow: 32768 }, file);
  assert.equal(raw(file).providers.box.contextWindow, 32768);
  saveProvider({ id: "box", type: "openai", baseUrl: "http://box/v1" }, file);
  assert.equal(raw(file).providers.box.contextWindow, 32768, "editing without a window keeps the one it has");
  assert.throws(() => saveProvider({ id: "box", type: "openai", contextWindow: -5 }, file), /context window/i);
});
