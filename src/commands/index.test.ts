import { test } from "node:test";
import assert from "node:assert/strict";
import { Conversation } from "../conversation.js";
import { runCommand, runEphemeral } from "./index.js";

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
  assert.ok(names.includes("schedule"));
  assert.ok(names.length > 3);
  for (const name of names.filter((n) => n !== "schedule")) {
    assert.equal(await runEphemeral(`/${name}`, ctx()), null, name);
  }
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
