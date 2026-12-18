import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// The user folder is fixed when user-dir.js is imported: point it at a temporary one first.
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-model-")));
process.env.MIKROBO_HOME = home;
const { Conversation, runIn } = await import("../conversation.js");
const { setTierConfig, setProviderConfig } = await import("../config.js");
const { applyTier, effective, getEffort, getModel, matchingTier, setModel } = await import("./model.js");
const { openConversation } = await import("../lifecycle.js");
const { tabView } = await import("../ui/tab-view.js");
const { loadConfig } = await import("../config.js");

const configure = (config: object) => fs.writeFileSync(path.join(home, "config.json"), JSON.stringify(config));

test("a tab that chose nothing follows the medium tier as the file stands now", () => {
  const c = new Conversation("m1");
  configure({});
  assert.deepEqual(effective(c), { model: "", effort: undefined }, "nothing set up");
  setTierConfig("medium", { model: "gemma3", effort: "low" });
  assert.deepEqual(effective(c), { model: "ollama/gemma3", effort: "low" });
  setTierConfig("medium", { model: "qwen3" });
  assert.equal(runIn(c, getModel), "ollama/qwen3", "an edit of the file applies without a restart");
  assert.equal(runIn(c, getEffort), "low");
});

test("a tab that chose a model keeps it when the medium tier changes", () => {
  const c = new Conversation("m2");
  configure({});
  setTierConfig("medium", { model: "a" });
  runIn(c, () => setModel("b"));
  setTierConfig("medium", { model: "c" });
  assert.equal(runIn(c, getModel), "ollama/b");
});

test("applyTier copies the tier's model and effort; a tier that is not set uses medium's", () => {
  configure({});
  setTierConfig("medium", { model: "med", effort: "medium" });
  setTierConfig("low", { model: "small", effort: "off" });
  const c = new Conversation("m3");
  applyTier("low", c);
  assert.deepEqual([c.model, c.effort, c.chosenTier], ["ollama/small", "off", "low"]);
  applyTier("high", c);
  assert.deepEqual([c.model, c.effort, c.chosenTier], ["ollama/med", "medium", "high"], "high is not set: medium's model and effort");
  setTierConfig("high", { effort: "high" });
  applyTier("high", c);
  assert.deepEqual([c.model, c.effort], ["ollama/med", "high"], "its own effort, medium's model");
});

test("matchingTier names the tier a tab is on, the one the user chose when two are the same", () => {
  configure({});
  setTierConfig("medium", { model: "m", effort: "low" });
  setTierConfig("low", { model: "m", effort: "low" });
  const c = new Conversation("m4");
  assert.equal(matchingTier(c), "medium", "a tab on no model is on medium");
  applyTier("low", c);
  assert.equal(matchingTier(c), "low");
  c.model = "other";
  assert.equal(matchingTier(c), null);
});

test("the page is told the model the tab really uses, also when it follows medium", () => {
  configure({});
  setTierConfig("medium", { model: "m", effort: "high" });
  const c = new Conversation("m5");
  const view = tabView(c, loadConfig().models);
  assert.deepEqual([view.model, view.effort, view.tier], ["ollama/m", "high", "medium"]);
});

test("a new tab starts on medium when nothing can be inherited, and inherits from the tab it is opened from otherwise", () => {
  configure({});
  assert.equal(openConversation().model, "", "nothing is set up yet");
  setTierConfig("medium", { model: "m", effort: "low" });
  const first = openConversation();
  assert.deepEqual([first.model, first.effort, first.chosenTier], ["ollama/m", "low", "medium"]);
  runIn(first, () => setModel("x"));
  first.chosenTier = undefined;
  const second = runIn(first, () => openConversation());
  assert.deepEqual([second.model, second.effort], ["ollama/x", "low"]);
  const resumed = openConversation("sess", [], { model: "ollama/saved", effort: "high" });
  assert.deepEqual([resumed.model, resumed.effort], ["ollama/saved", "high"], "a resumed session keeps its own");
});

test("setModel writes the full name", () => {
  configure({});
  setProviderConfig("box", { type: "ollama", baseUrl: "http://box:11434" });
  setProviderConfig("ollama", { type: "ollama" });
  const c = new Conversation("m6");
  runIn(c, () => setModel("llama3"));
  assert.equal(c.model, "ollama/llama3");
  runIn(c, () => setModel("box/llama3"));
  assert.equal(c.model, "box/llama3");
});
