import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// The workspace is fixed when paths.ts is imported: change directory before loading the tools.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-list-")));
const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-list-out-")));
fs.writeFileSync(path.join(ws, "notes.txt"), "inside\n");
fs.mkdirSync(path.join(ws, "src"));
fs.writeFileSync(path.join(ws, "src", "a.ts"), "const a = 1;\n");
fs.writeFileSync(path.join(outside, "secret.txt"), "outside\n");
fs.symlinkSync(outside, path.join(ws, "shortcut"));
process.chdir(ws);

const { default: tool } = await import("./list.js");
const signal = new AbortController().signal;
const call = (args: Record<string, unknown>) => tool.exec(args, { agentId: "main", signal });

test("list_files lists the workspace", async () => {
  const out = await call({});
  assert.match(out, /notes\.txt/);
  assert.match(out, /src\//);
});

test("list_files refuses to list outside the workspace", async () => {
  await assert.rejects(call({ path: ".." }), /outside the workspace/);
  await assert.rejects(call({ path: outside }), /outside the workspace/);
  await assert.rejects(call({ path: "shortcut" }), /outside the workspace/);
  await assert.rejects(call({ path: "shortcut/secret.txt" }), /outside the workspace/);
});
