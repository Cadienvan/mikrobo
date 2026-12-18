import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createStore, setAnalytics } from "../analytics/store.js";
import { Conversation } from "../conversation.js";
import { createSkill } from "../skills/skills.js";
import { runCommand, runEphemeral, skillRequest, suggestions } from "./index.js";

// /analytics reads and writes a database: never the real data/ folder.
setAnalytics(createStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-index-")), "analytics.db")));

const EPHEMERAL = ["schedule", "analytics", "setup", "provider", "auto"];
const ctx = () => ({ conversation: new Conversation("s") });

// edit with an invalid cadence fails before touching the schedules file and echoes the text it received.
test("the rest of the command keeps newlines and double spaces", async () => {
  const result = await runEphemeral("/schedule edit abcd 5x  y\n\nz", ctx());
  assert.equal(result?.failed, true);
  assert.ok(result?.notice.includes("5x  y\n\nz"), result?.notice);
});

test("the same rest arrives intact through runCommand", async () => {
  const reply = await runCommand("/schedule edit abcd 5x  y\nz", ctx());
  assert.ok(reply?.includes("5x  y\nz"), reply ?? "");
  assert.ok(reply?.startsWith("Error in /schedule:"));
});

test("schedule is ephemeral, even written as / schedule", async () => {
  const plain = await runEphemeral("/schedule pause", ctx());
  assert.deepEqual(plain, { notice: "Use `/schedule pause <id>`.", failed: true });
  const spaced = await runEphemeral("/ schedule pause", ctx());
  assert.deepEqual(spaced, plain);
});

test("an error in an ephemeral command is reported as failed", async () => {
  const result = await runEphemeral("/schedule edit abcd", ctx());
  assert.deepEqual(result, { notice: "Use `/schedule edit <id> <cadence>`.", failed: true });
});

test("the other commands are not ephemeral", async () => {
  const help = await runCommand("/help", ctx());
  const names = [...help!.matchAll(/^- `\/(\S+)/gm)].map((m) => m[1]);
  for (const name of EPHEMERAL) assert.ok(names.includes(name), name);
  assert.ok(names.length > 3);
  for (const name of names.filter((n) => !EPHEMERAL.includes(n))) {
    assert.equal(await runEphemeral(`/${name}`, ctx()), null, name);
  }
});

test("analytics is ephemeral: it runs outside the conversation", async () => {
  assert.deepEqual(await runEphemeral("/analytics", ctx()), { notice: "No data.", failed: false });
});

test("an unknown command or plain text is not ephemeral", async () => {
  assert.equal(await runEphemeral("/doesnotexist", ctx()), null);
  assert.equal(await runEphemeral("hello /schedule", ctx()), null);
  assert.equal(await runEphemeral("", ctx()), null);
  assert.equal(await runCommand("hello", ctx()), null);
});

test("an unknown command suggests /help", async () => {
  assert.match((await runCommand("/doesnotexist", ctx()))!, /Unknown command: \/doesnotexist/);
});

test("help documents m versus mo, the one-off forms and the options", async () => {
  const help = (await runCommand("/help", ctx()))!;
  assert.match(help, /`5m` \(minutes\)/);
  assert.match(help, /`2mo` \(months\)/);
  assert.match(help, /`15:00`, `2026-12-24 15:00`/);
  assert.match(help, /--auto-destroy/);
  assert.match(help, /--reuse-tab/);
});

test("a skill is invoked like a command and reaches the model as a request to load it, with the rest as the task", () => {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-sk-"));
  createSkill(path.join(user, "skills"), { name: "random-number-skill", description: "gives a number", instructions: "Say 4." });
  const none = fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-ws-"));
  assert.equal(skillRequest("/random-number-skill", user, none), 'Use the skill "random-number-skill": load it with skill_load and follow it.');
  assert.equal(skillRequest("/ random-number-skill  between 1 and\n10 ", user, none), 'Use the skill "random-number-skill": load it with skill_load and follow it for this task:\nbetween 1 and\n10');
  assert.equal(skillRequest("/unknown", user, none), null);
  assert.equal(skillRequest("random-number-skill", user, none), null, "not a command: a plain message");
  assert.equal(skillRequest("/model", user, none), null, "a command is never a skill");
});

test("a skill named like a command does not hide the command, and the suggestions list commands first and then skills", () => {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-sk-"));
  const root = path.join(user, "skills");
  createSkill(root, { name: "model", description: "clashes", instructions: "x" });
  createSkill(root, { name: "notes", description: "writes   notes\nfast", instructions: "x" });
  createSkill(root, { name: "fix", description: "fixes", instructions: "x", argumentHint: "<issue>" });
  const none = fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-ws-"));
  assert.equal(skillRequest("/model", user, none), null);
  const list = suggestions(user, none);
  assert.deepEqual(list.filter((s) => s.kind === "skill"), [
    { name: "fix", description: "fixes", kind: "skill", hint: "<issue>" },
    { name: "notes", description: "writes notes fast", kind: "skill" },
  ]);
  // Commands take the hint from their usage; without arguments there is none.
  const hint = (name: string) => list.find((s) => s.name === name)?.hint;
  assert.equal(hint("network"), "[on|off]");
  assert.equal(hint("mcp"), "[add|remove|enable|disable|tools|logout|reload]");
  assert.equal(hint("skills"), undefined);
  assert.equal(hint("help"), undefined);
  assert.equal(list.filter((s) => s.name === "model").length, 1);
  assert.ok(list.findIndex((s) => s.name === "help") < list.findIndex((s) => s.name === "notes"));
  assert.ok(list.every((s) => s.description));
});

test("/clear opens a new session in the tab and empties the conversation", async () => {
  const c = ctx();
  c.conversation.messages.push({ role: "user", content: "hello" }, { role: "assistant", content: "hi" });
  const before = c.conversation.messages.length;
  const reply = await runCommand("/clear", c);
  assert.notEqual(c.conversation.sessionId, "s");
  assert.equal(c.conversation.messages.length, before - 2);
  assert.equal(reply, `New session: ${c.conversation.sessionId}. The previous one, s, is under Previous.`);
  assert.equal(await runEphemeral("/clear", ctx()), null);
});
