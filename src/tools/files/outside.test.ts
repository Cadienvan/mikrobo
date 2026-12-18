import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { Conversation, runIn } from "../../conversation.js";

// Approval requests write to the session file: here the append is a no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

// A workspace with a sibling folder next to it: the read tools must not reach that one without the user.
const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-outside-")));
const ws = path.join(parent, "ws");
fs.mkdirSync(ws);
fs.writeFileSync(path.join(ws, "inside.txt"), "INSIDE\n");
fs.writeFileSync(path.join(parent, "outside.txt"), "OUTSIDE-SECRET\n");
fs.symlinkSync(parent, path.join(ws, "up"));
process.chdir(ws);

const files = (await import("./index.js")).default;
const { answerApproval } = await import("../../approvals.js");
const signal = new AbortController().signal;

async function callDenied(c: Conversation, tool: string, args: Record<string, unknown>) {
  const result = runIn(c, () => files[tool].exec(args, { agentId: "main", signal }));
  for (let i = 0; i < 200 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(c.pending.length, 1, `${tool} ${JSON.stringify(args)} did not ask`);
  assert.equal(c.pending[0].request.title, "read outside the workspace");
  runIn(c, () => answerApproval(c.pending[0].id, "no"));
  return await result;
}

test("list_files, read_file and search_files ask before leaving the workspace, by path or through a link", async () => {
  const c = new Conversation("out");
  for (const [tool, args] of [
    ["list_files", { path: ".." }],
    ["list_files", { path: parent }],
    ["list_files", { path: "up" }],
    ["read_file", { path: "../outside.txt" }],
    ["read_file", { path: "up/outside.txt" }],
    ["search_files", { pattern: "OUTSIDE", path: ".." }],
  ] as const) {
    const result = await callDenied(c, tool, args);
    assert.match(result, /^DENY: the user denied it/, `${tool} ${JSON.stringify(args)}`);
    assert.doesNotMatch(result, /OUTSIDE-SECRET|outside\.txt/);
  }
});

test("inside the workspace they do not ask", async () => {
  const c = new Conversation("in");
  const call = (tool: string, args: Record<string, unknown>) => runIn(c, () => files[tool].exec(args, { agentId: "main", signal }));
  assert.match(await call("list_files", {}), /inside\.txt/);
  assert.match(await call("read_file", { path: "inside.txt" }), /INSIDE/);
  assert.match(await call("search_files", { pattern: "INSIDE" }), /inside\.txt/);
  assert.equal(c.pending.length, 0);
});

test("with /auto they read outside without asking", async () => {
  const c = new Conversation("auto");
  c.autoMode = "read";
  assert.match(await runIn(c, () => files.read_file.exec({ path: "../outside.txt" }, { agentId: "main", signal })), /OUTSIDE-SECRET/);
  assert.equal(c.pending.length, 0);
});
