import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { answerApproval } from "../../approvals.js";
import { spawnSync } from "node:child_process";
import { Conversation, runIn } from "../../conversation.js";

fs.appendFileSync = () => {};
syncBuiltinESMExports();

const darwin = process.platform === "darwin";
const seatbelt = darwin && spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"]).status === 0;
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-bash-")));
process.chdir(ws);
const bash = (await import("./index.js")).default;
const runCode = (await import("../run-code/index.js")).default;

const call = (tool: typeof bash, c: Conversation, args: Record<string, unknown>) =>
  runIn(c, () => tool.exec(args, { agentId: "main", signal: new AbortController().signal }));
async function reply(c: Conversation, how: "yes" | "no") {
  for (let i = 0; i < 200 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  const [pending] = c.pending;
  assert.ok(pending, "no approval request");
  runIn(c, () => answerApproval(pending.id, how));
  return pending.request;
}

test("unsandboxed without a reason is an error and asks nothing", async () => {
  const c = new Conversation("b1");
  await assert.rejects(call(bash, c, { command: "touch x", unsandboxed: true }), /needs a reason/);
  await assert.rejects(call(bash, c, { command: "touch x", unsandboxed: true, reason: "  " }), /needs a reason/);
  assert.equal(c.pending.length, 0);
  assert.equal(fs.existsSync(path.join(ws, "x")), false);
});

test("denied: the command does not run and the reply is a DENY", { skip: !darwin }, async () => {
  const c = new Conversation("b2");
  const running = call(bash, c, { command: "touch denied-marker", unsandboxed: true, reason: "test" });
  const request = await reply(c, "no");
  assert.equal(request.title, "run a command OUTSIDE the sandbox");
  assert.match(await running, /^DENY: the user denied it/);
  assert.equal(fs.existsSync(path.join(ws, "denied-marker")), false);
});

test("approved: the command runs", { skip: !darwin }, async () => {
  const c = new Conversation("b3");
  const running = call(bash, c, { command: "touch approved-marker", unsandboxed: true, reason: "test" });
  await reply(c, "yes");
  assert.match(await running, /exit code: 0/);
  assert.equal(fs.existsSync(path.join(ws, "approved-marker")), true);
});

test("run_code can leave the sandbox the same way", { skip: !darwin }, async () => {
  fs.writeFileSync(path.join(ws, "s.js"), 'console.log("ran")');
  const c = new Conversation("b4");
  const outside = call(runCode, c, { runner: "node", target: "s.js", unsandboxed: true, reason: "test" });
  assert.equal((await reply(c, "yes")).title, "run a command OUTSIDE the sandbox");
  assert.match(await outside, /ran/);
  await assert.rejects(call(runCode, c, { runner: "node", target: "s.js", unsandboxed: true }), /needs a reason/);
});

test("a plain run_code still asks the usual question", { skip: !seatbelt }, async () => {
  fs.writeFileSync(path.join(ws, "s.js"), 'console.log("ran")');
  const c = new Conversation("b5");
  const plain = call(runCode, c, { runner: "node", target: "s.js" });
  assert.equal((await reply(c, "yes")).title, "run code");
  assert.match(await plain, /ran/);
});
