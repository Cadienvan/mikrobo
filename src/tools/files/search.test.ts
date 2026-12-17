import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-search-")));
process.chdir(root); // WORKSPACE is fixed on import
const { default: tool } = await import("./search.js");

const search = (args: Record<string, unknown>) => tool.exec(args, { agentId: "a", signal: new AbortController().signal });
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};

write("app/[id]/café.ts", "one\nNEEDLE here\n");
write("app/note.md", "NEEDLE note\n");
write(".env", "NEEDLE secret\n");
write("ignored/x.ts", "NEEDLE ignored\n");
write(".gitignore", "ignored\n");

const common = async () => {
  assert.equal(await search({ pattern: "NEEDLE", path: "app/[id]", glob: "*.ts" }), "app/[id]/café.ts:2:NEEDLE here");
  assert.equal(await search({ pattern: "NEEDLE", path: "app/note.md" }), "app/note.md:1:NEEDLE note");
  assert.equal(await search({ pattern: "needle here", ignore_case: true }), "app/[id]/café.ts:2:NEEDLE here");
  assert.equal(await search({ pattern: "--help" }), "No results");
  assert.doesNotMatch(await search({ pattern: "NEEDLE" }), /secret/);
  await assert.rejects(async () => search({ pattern: "(" }));
  await assert.rejects(async () => search({ pattern: "x", path: "missing" }), /does not exist/);
};

test("outside a repository it searches with grep", async () => {
  await common();
  assert.match(await search({ pattern: "NEEDLE" }), /ignored\/x\.ts/);
});

test("an unreadable file does not hide the other results", async () => {
  write("app/locked.ts", "NEEDLE\n");
  fs.chmodSync(path.join(root, "app/locked.ts"), 0);
  assert.match(await search({ pattern: "NEEDLE", path: "app" }), /note\.md/);
  fs.rmSync(path.join(root, "app/locked.ts"));
});

test("in a repository it skips ignored files, but searches them if named", async () => {
  execFileSync("git", ["init", "-q"], { cwd: root });
  await common();
  assert.doesNotMatch(await search({ pattern: "NEEDLE" }), /ignored/);
  assert.equal(await search({ pattern: "NEEDLE", path: "ignored" }), "ignored/x.ts:1:NEEDLE ignored");
});
