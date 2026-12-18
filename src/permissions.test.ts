import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { answerApproval } from "./approvals.js";
import { Conversation, runIn } from "./conversation.js";
import { authorize, type PermissionRequest } from "./permissions.js";

// requestApproval writes an event to the real session file: in this process the append becomes a no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

const signal = new AbortController().signal;
// Omit distributed over the union: Omit<Union> would lose each action's own fields.
type Request = PermissionRequest extends infer R ? (R extends unknown ? Omit<R, "agentId" | "signal"> : never) : never;
const ask = (c: Conversation, request: Request) =>
  runIn(c, () => authorize({ agentId: "main", signal, ...request } as PermissionRequest));
async function reply(c: Conversation, how: "yes" | "no" | "always") {
  for (let i = 0; i < 200 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  const [pending] = c.pending;
  assert.ok(pending, "no approval request");
  runIn(c, () => answerApproval(pending.id, how));
  return pending.request;
}

test('"always" for run_code covers all of run_code, in the same tab', async () => {
  const c = new Conversation("p1");
  const first = ask(c, { action: "run_code", runner: "node", target: "a.js", args: [] });
  await reply(c, "always");
  assert.deepEqual(await first, { allow: true });
  assert.deepEqual(await ask(c, { action: "run_code", runner: "node", target: "b.js", args: [] }), { allow: true });
  assert.equal(c.pending.length, 0);
  const other = new Conversation("p1b");
  const asked = ask(other, { action: "run_code", runner: "node", target: "a.js", args: [] });
  await reply(other, "yes");
  await asked;
});

test('"always" for web_fetch is per domain', async () => {
  const c = new Conversation("p2");
  const first = ask(c, { action: "web_fetch", url: "https://a.example/x", host: "a.example" });
  await reply(c, "always");
  await first;
  assert.deepEqual(await ask(c, { action: "web_fetch", url: "https://a.example/y", host: "a.example" }), { allow: true });
  const second = ask(c, { action: "web_fetch", url: "https://b.example/", host: "b.example" });
  assert.equal((await reply(c, "no")).title, "read a page from b.example");
  assert.deepEqual(await second, { allow: false, reason: "the user denied it" });
});

test("bash does not offer \"always\"", async () => {
  const c = new Conversation("p3");
  const asked = ask(c, { action: "bash", command: "ls" });
  for (let i = 0; i < 200 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(c.pending[0].request.allowAlways, false);
  await reply(c, "yes");
  await asked;
});

test("mcp: the detail is the arguments JSON, truncated if long", async () => {
  const c = new Conversation("p4");
  const asked = ask(c, { action: "mcp", server: "s", tool: "t", args: { text: "x".repeat(5000) } });
  const request = await reply(c, "yes");
  await asked;
  assert.ok(request.detail!.startsWith('{\n  "text": "xxx'));
  assert.ok(request.detail!.endsWith("\n[…]"));
  assert.ok(request.detail!.length < 1600);
  assert.equal(request.allowAlways, true);
});

test("leaving the sandbox always asks, shows command and reason, and refuses \"always\"", async () => {
  const c = new Conversation("p-escape");
  const asked = ask(c, { action: "unsandboxed", command: "git push", reason: "needs the ssh key" });
  const request = await reply(c, "yes");
  assert.deepEqual(await asked, { allow: true });
  assert.equal(request.title, "run a command OUTSIDE the sandbox");
  assert.equal(request.allowAlways, false);
  assert.match(request.detail!, /git push/);
  assert.match(request.detail!, /reason: needs the ssh key/);
  assert.match(request.detail!, /network ON/);

  const again = ask(c, { action: "unsandboxed", command: "git push", reason: "again" });
  await reply(c, "yes");
  await again;
  const refused = ask(c, { action: "unsandboxed", command: "ls", reason: "x" });
  for (let i = 0; i < 200 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(runIn(c, () => answerApproval(c.pending[0].id, "always")), false, "always is not accepted");
  await reply(c, "no");
  assert.deepEqual(await refused, { allow: false, reason: "the user denied it" });
});

test("an \"always\" for bash or run_code does not cover leaving the sandbox", async () => {
  const c = new Conversation("p-escape2");
  const first = ask(c, { action: "run_code", runner: "node", target: "a.js", args: [] });
  await reply(c, "always");
  await first;
  const escape = ask(c, { action: "unsandboxed", command: "node a.js", reason: "r" });
  const request = await reply(c, "no");
  assert.equal(request.title, "run a command OUTSIDE the sandbox");
  assert.deepEqual(await escape, { allow: false, reason: "the user denied it" });
});

test("creating a skill shows the instructions and every supporting file the user approves", async () => {
  const c = new Conversation("p-skill-files");
  const asked = ask(c, {
    action: "skill_create", name: "random", scope: "project", description: "Roll a die",
    instructions: "Run python3 roll.py", files: [{ path: "roll.py", content: "print(4)" }],
  });
  const request = (await reply(c, "yes")) as { detail: string };
  assert.match(request.detail, /SKILL\.md:\nRun python3 roll\.py/);
  assert.match(request.detail, /roll\.py:\nprint\(4\)/);
  assert.deepEqual(await asked, { allow: true });
});

test("creating a skill asks every time, and says which skill and where", async () => {
  const c = new Conversation("p-skill");
  const first = ask(c, { action: "skill_create", name: "notes", scope: "user", description: "write notes" });
  const request = (await reply(c, "yes")) as { title: string; detail: string; allowAlways: boolean };
  assert.equal(request.allowAlways, false);
  assert.match(request.title, /user skill "notes"/);
  assert.match(request.detail, /write notes/);
  assert.deepEqual(await first, { allow: true });
  const second = ask(c, { action: "skill_create", name: "other", scope: "project", description: "d" });
  await reply(c, "no");
  assert.deepEqual(await second, { allow: false, reason: "the user denied it" });
});

test("reading inside the workspace is free, outside it asks and offers no \"always\"", async () => {
  const c = new Conversation("p-read");
  assert.deepEqual(await ask(c, { action: "read", tool: "list_files", path: "." }), { allow: true });
  assert.deepEqual(await ask(c, { action: "read", tool: "read_file", path: "package.json" }), { allow: true });
  const asked = ask(c, { action: "read", tool: "list_files", path: "/" });
  const request = await reply(c, "no");
  assert.equal(request.title, "read outside the workspace");
  assert.equal(request.detail, "list_files: /");
  assert.equal(request.allowAlways, false);
  assert.deepEqual(await asked, { allow: false, reason: "the user denied it" });
  const parent = ask(c, { action: "read", tool: "search_files", path: ".." });
  await reply(c, "yes");
  assert.deepEqual(await parent, { allow: true });
});

test("/auto approves reads only; /auto yolo also writes and runs, but never leaves the sandbox; each tab on its own", async () => {
  const c = new Conversation("p-auto");
  c.autoMode = "read";
  assert.deepEqual(await ask(c, { action: "read", tool: "read_file", path: "/etc/hostname" }), { allow: true });
  assert.deepEqual(await ask(c, { action: "web_fetch", url: "https://a.example/", host: "a.example" }), { allow: true });
  const bash = ask(c, { action: "bash", command: "ls" });
  await reply(c, "yes");
  await bash;
  const write = ask(c, { action: "write_file", path: "/tmp/mikrobo-auto-test.txt" });
  await reply(c, "no");
  await write;

  c.autoMode = "yolo";
  for (const request of [
    { action: "bash", command: "ls" },
    { action: "run_code", runner: "node", target: "a.js", args: [] },
    { action: "write_file", path: "/tmp/mikrobo-auto-test.txt" },
    { action: "mcp", server: "s", tool: "t", args: {} },
    { action: "skill_delete", name: "x", scope: "user", folder: "/x" },
  ] as Request[]) {
    assert.deepEqual(await ask(c, request), { allow: true }, request.action);
  }
  assert.equal(c.pending.length, 0);
  const escape = ask(c, { action: "unsandboxed", command: "git push", reason: "ssh" });
  await reply(c, "no");
  assert.deepEqual(await escape, { allow: false, reason: "the user denied it" });
  assert.deepEqual(await ask(c, { action: "delete_file", path: "/tmp/x" }), { allow: false, reason: `"/tmp/x" is outside the workspace (${fs.realpathSync(process.cwd())})` });

  const other = new Conversation("p-auto2");
  const asked = ask(other, { action: "read", tool: "read_file", path: "/etc/hostname" });
  await reply(other, "yes");
  await asked;
});
