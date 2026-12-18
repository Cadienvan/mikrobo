import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalRef, findModel, modelIssue, scanProviders, usableNames } from "./catalog.js";
import type { ListedModel, Provider } from "../providers/types.js";
import type { Providers } from "../providers/registry.js";

const fake = (id: string, list: ListedModel[] | Error, authoritativeCatalog: boolean): Provider => ({
  id,
  type: "ollama",
  baseUrl: `http://${id}`,
  remote: false,
  authoritativeCatalog,
  chat: async function* () {},
  listModels: async () => {
    if (list instanceof Error) throw list;
    return list;
  },
});
const providers = (...list: Provider[]): Providers => new Map(list.map((p) => [p.id, p]));

test("scanProviders lists every provider's models by full name, in the order of the configuration", async () => {
  const all = providers(fake("local", [{ name: "b" }, { name: "a", issue: "no tools" }], true), fake("cloud", [{ name: "gpt" }], false));
  const { models, problems } = await scanProviders(all);
  assert.deepEqual(models, [
    { name: "local/a", provider: "local", issue: "no tools" },
    { name: "local/b", provider: "local" },
    { name: "cloud/gpt", provider: "cloud" },
  ]);
  assert.deepEqual(problems, []);
  assert.deepEqual(usableNames(models), ["local/b", "cloud/gpt"]);
});

test("a provider that fails is reported and does not hide the others", async () => {
  const all = providers(fake("down", new Error("down: cannot reach http://down"), true), fake("up", [{ name: "m" }], true));
  const { models, problems } = await scanProviders(all);
  assert.deepEqual(models.map((m) => m.name), ["up/m"]);
  assert.deepEqual(problems, [{ provider: "down", error: "down: cannot reach http://down" }]);
});

test("modelIssue: Ollama knows what is installed, other providers let an unlisted model through, an unknown provider is refused", () => {
  const all = providers(fake("ollama", [], true), fake("cloud", [], false));
  const catalog = [{ name: "ollama/bad", provider: "ollama", issue: "no tools" }, { name: "ollama/ok", provider: "ollama" }];
  assert.equal(modelIssue(catalog, "ollama/ok", all), undefined);
  assert.equal(modelIssue(catalog, "ok", all), undefined, "a bare name is Ollama's");
  assert.equal(modelIssue(catalog, "ollama/bad", all), "no tools");
  assert.equal(modelIssue(catalog, "ollama/missing", all), "not installed");
  assert.equal(modelIssue(catalog, "cloud/anything", all), undefined);
  assert.equal(modelIssue(catalog, "nowhere/x", all), "not installed", "no such prefix: the whole text is taken for an Ollama model");
  assert.equal(modelIssue(catalog, "x", providers(fake("cloud", [], false))), "unknown provider");
});

test("findModel completes a bare name when one provider has it, refuses it when several do", () => {
  const all = providers(fake("ollama", [], true), fake("box", [], true), fake("cloud", [], false));
  const catalog = [
    { name: "ollama/llama3", provider: "ollama" },
    { name: "box/llama3", provider: "box" },
    { name: "cloud/gpt", provider: "cloud" },
  ];
  assert.deepEqual(findModel(catalog, "gpt", all), { ref: "cloud/gpt" });
  assert.deepEqual(findModel(catalog, "box/llama3", all), { ref: "box/llama3" });
  assert.match((findModel(catalog, "llama3", all) as { error: string }).error, /several providers \(ollama\/llama3, box\/llama3\)/);
  assert.deepEqual(findModel(catalog, "unlisted", all), { ref: "ollama/unlisted" });
  assert.equal(canonicalRef("llama3", all), "ollama/llama3");
  assert.equal(canonicalRef("llama3", providers(fake("cloud", [], false))), "llama3", "nobody takes it: unchanged");
});
