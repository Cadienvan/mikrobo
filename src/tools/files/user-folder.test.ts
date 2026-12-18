import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Conversation, runIn } from "../../conversation.js";

// MIKROBO's own folder sits inside the workspace here, the way it does when someone works from their home.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-userfolder-")));
const home = path.join(ws, ".mikrobo");
fs.mkdirSync(home);
fs.writeFileSync(path.join(home, "config.json"), '{"providers":{"x":{"apiKey":"SECRET-KEY"}}}');
fs.writeFileSync(path.join(ws, "notes.txt"), "SECRET-KEY is not here, but a search for it must not look in .mikrobo\n");
fs.symlinkSync(home, path.join(ws, "shortcut"));
process.env.MIKROBO_HOME = home;
process.chdir(ws);

const files = (await import("./index.js")).default;
const { authorize } = await import("../../permissions.js");
const signal = new AbortController().signal;
const call = (tool: string, args: Record<string, unknown>) => runIn(new Conversation("uf"), () => files[tool].exec(args, { agentId: "main", signal }));

test("no tool reads MIKROBO's own folder, by its path or through a link", async () => {
  for (const target of [".mikrobo/config.json", "shortcut/config.json", path.join(home, "config.json")]) {
    await assert.rejects(call("read_file", { path: target }), /MIKROBO's own folder/, target);
  }
  await assert.rejects(call("list_files", { path: ".mikrobo" }), /MIKROBO's own folder/);
  await assert.rejects(call("search_files", { pattern: "SECRET", path: "shortcut" }), /MIKROBO's own folder/);
});

test("a listing or a search from the folder around it does not show what is inside", async () => {
  assert.doesNotMatch(await call("list_files", {}), /\.mikrobo/);
  const found = await call("search_files", { pattern: "SECRET-KEY" });
  assert.match(found, /notes\.txt/);
  assert.doesNotMatch(found, /config\.json|apiKey/);
});

test("nothing writes, edits or deletes there, and the user is not even asked", async () => {
  fs.writeFileSync(path.join(ws, "other.txt"), "x");
  for (const [action, target] of [["write_file", ".mikrobo/config.json"], ["edit_file", "shortcut/config.json"], ["delete_file", ".mikrobo/config.json"], ["write_file", ".mikrobo/new.json"]] as const) {
    const decision = await runIn(new Conversation("uf2"), () => authorize({ agentId: "main", signal, action, path: target }));
    assert.deepEqual(decision, { allow: false, reason: "that is MIKROBO's own folder (settings, API keys, history)" }, `${action} ${target}`);
  }
  assert.deepEqual(await runIn(new Conversation("uf3"), () => authorize({ agentId: "main", signal, action: "write_file", path: "other.txt" })), { allow: true });
  assert.match(fs.readFileSync(path.join(home, "config.json"), "utf-8"), /SECRET-KEY/);
});

test("the files around it are untouched by all this", async () => {
  assert.match(await call("read_file", { path: "notes.txt" }), /is not here/);
});
