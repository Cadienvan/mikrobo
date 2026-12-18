import { test, after } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fakeServer, json } from "../providers/fake-server.js";

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-setupcmd-")));
process.env.MIKROBO_HOME = home;
const server = await fakeServer((seen, res) =>
  json(res, seen.url === "/api/tags" ? { models: [{ name: "gemma3", capabilities: ["tools"] }, { name: "qwen3", capabilities: ["tools"] }, { name: "vision", capabilities: ["vision"] }] } : {}),
);
after(() => server.close());
const configFile = path.join(home, "config.json");
const write = (content: object) => fs.writeFileSync(configFile, JSON.stringify(content));
const read = () => JSON.parse(fs.readFileSync(configFile, "utf-8"));

const { runEphemeral, runCommand } = await import("./index.js");
const { Conversation } = await import("../conversation.js");
const ctx = () => ({ conversation: new Conversation("setup-cmd") });
const run = async (input: string) => (await runEphemeral(input, ctx()))!;

test("/setup and /provider run outside the conversation, so nothing typed there reaches the session", async () => {
  write({ providers: { ollama: { type: "ollama", baseUrl: server.url } } });
  assert.equal((await run("/setup")).failed, false);
  assert.equal((await run("/provider")).failed, false);
  assert.match((await runCommand("/help", ctx()))!, /`\/setup \[model\]/);
});

test("/setup lists the providers and models, and says how to choose when several can be used", async () => {
  write({ providers: { ollama: { type: "ollama", baseUrl: server.url } } });
  const { notice } = await run("/setup");
  assert.match(notice, /- ollama \(ollama, http:\/\/127\.0\.0\.1:\d+, local\): 2 usable models/);
  assert.match(notice, /- ollama\/gemma3\n- ollama\/qwen3/);
  assert.doesNotMatch(notice, /vision/, "a model without tools is not offered");
  assert.match(notice, /Choose the model for the medium tier/);
  assert.match(notice, /\/provider add <name> <ollama\|openai\|anthropic>/);
});

test("/setup <model> sets the medium tier, with or without the provider in the name, and an effort", async () => {
  write({ providers: { ollama: { type: "ollama", baseUrl: server.url } } });
  assert.match((await run("/setup gemma3")).notice, /Medium tier: ollama\/gemma3 · effort default/);
  assert.deepEqual(read().models.medium, { provider: "ollama", model: "gemma3" });
  assert.match((await run("/setup ollama/qwen3 --effort low")).notice, /Medium tier: ollama\/qwen3 · effort low/);
  assert.deepEqual(read().models.medium, { provider: "ollama", model: "qwen3", effort: "low" });
  assert.match((await run("/setup")).notice, /The medium tier is set/);
});

test("/setup refuses a model that cannot be used, a bad effort and several names, and changes nothing", async () => {
  write({ providers: { ollama: { type: "ollama", baseUrl: server.url } } });
  const before = fs.readFileSync(configFile, "utf-8");
  for (const [input, message] of [
    ["/setup vision", /Model not usable \(no tools\)/],
    ["/setup missing", /Model not usable \(not installed\)/],
    ["/setup gemma3 --effort max", /Invalid effort: max/],
    ["/setup gemma3 qwen3", /one model name/],
  ] as const) {
    const result = await run(input);
    assert.equal(result.failed, true, input);
    assert.match(result.notice, message, input);
  }
  assert.equal(fs.readFileSync(configFile, "utf-8"), before);
});

test("/setup suggests the only usable model", async () => {
  const one = await fakeServer((seen, res) => json(res, seen.url === "/api/tags" ? { models: [{ name: "solo", capabilities: ["tools"] }] } : {}));
  try {
    write({ providers: { ollama: { type: "ollama", baseUrl: one.url } } });
    assert.match((await run("/setup")).notice, /Only one model is usable: `\/setup ollama\/solo`/);
  } finally {
    await one.close();
  }
});

test("/setup with nothing answering says what to do", async () => {
  const gone = await fakeServer(() => {});
  const url = gone.url;
  await gone.close();
  write({ providers: { ollama: { type: "ollama", baseUrl: url } } });
  const { notice } = await run("/setup");
  assert.match(notice, /not answering: ollama: cannot reach/);
  assert.match(notice, /No usable model found/);
  assert.match(notice, /No Ollama answers/);
});

test("/provider add saves a provider; a key typed in the chat is refused, a variable is accepted", async () => {
  write({ models: { medium: { provider: "ollama", model: "m" } } });
  assert.match((await run(`/provider add box ollama --url ${server.url} --models a,b`)).notice, /Provider box saved/);
  assert.deepEqual(read().providers.box, { type: "ollama", baseUrl: server.url, models: ["a", "b"] });
  assert.deepEqual(Object.keys(read().providers), ["ollama", "box"]);

  const typed = await run("/provider add leak ollama --key sk-SECRET");
  assert.equal(typed.failed, true);
  assert.match(typed.notice, /A key is not typed in the chat/);
  assert.equal(JSON.stringify(read()).includes("sk-SECRET"), false);
  assert.equal(read().providers.leak, undefined);

  assert.match((await run("/provider add viaenv ollama --key-env SOME_KEY")).notice, /key from \$SOME_KEY \(NOT SET\)/);
  assert.deepEqual(read().providers.viaenv, { type: "ollama", apiKey: { env: "SOME_KEY" } });
});

test("/provider add and remove check their arguments", async () => {
  write({ models: { medium: { provider: "box", model: "m" } }, providers: { box: { type: "ollama" }, spare: { type: "ollama" } } });
  assert.match((await run("/provider add onlyname")).notice, /Use `\/provider add <name>/);
  assert.match((await run("/provider add x gemini")).notice, /Unsupported provider type "gemini"/);
  assert.match((await run("/provider remove")).notice, /Use `\/provider remove <name>`/);
  assert.match((await run("/provider remove box")).notice, /medium tier uses a model from box/);
  assert.equal((await run("/provider remove spare")).notice, "Provider spare removed.");
  assert.deepEqual(Object.keys(read().providers), ["box"]);
  assert.match((await run("/provider frobnicate")).notice, /Unknown action: frobnicate/);
});
