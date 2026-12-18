import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import type { SubAgentInfo } from "../../agents/registry.js";
import { Conversation, runIn } from "../../conversation.js";
import { CONFLICT_NOTE, RULES_TOOL_NOTE } from "../../rules/rules.js";

// An approval given in auto mode is written to the session file: in this process the append is a no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

// The workspace is fixed when paths.ts is imported: change directory before loading the tools.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-tools-")));
const put = (rel: string, text: string): string => {
  const file = path.join(ws, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
put("MIKROBO.md", "RULE-PROJECT");
put("src/MIKROBO.md", "RULE-SRC");
put("src/a.ts", "const a = 1;\nconst needle = 2;\n");
put("lib/b.ts", "const b = 1;\n");
process.chdir(ws);

const files = (await import("./index.js")).default;
const AGENT = { id: "agent-t", rulesSeen: new Set<string>() } as unknown as SubAgentInfo;
const call = (conversation: Conversation, tool: string, args: Record<string, unknown>, agentId = "main") =>
  runIn(conversation, () => files[tool].exec(args, { agentId, signal: new AbortController().signal }));
const fresh = () => {
  const conversation = new Conversation("s-tools");
  conversation.agents.set(AGENT.id, { id: AGENT.id, rulesSeen: new Set<string>() } as unknown as SubAgentInfo);
  return conversation;
};
const BLOCK = "[rules: src/MIKROBO.md]\nRULE-SRC";

test("read_file: rules come before the content, only once; the project level is not repeated", async () => {
  const c = fresh();
  const first = await call(c, "read_file", { path: "src/a.ts" });
  assert.ok(first.includes(BLOCK));
  assert.ok(first.indexOf("RULE-SRC") < first.indexOf("const a = 1;"), "before the content");
  assert.ok(!first.includes("RULE-PROJECT"), "the project level is already in the prompt");
  assert.equal(await call(c, "read_file", { path: "src/a.ts" }), "const a = 1;\nconst needle = 2;\n");
});

test("read_file: another agent has its own context and sees the rules again", async () => {
  const c = fresh();
  await call(c, "read_file", { path: "src/a.ts" });
  assert.ok((await call(c, "read_file", { path: "src/a.ts" }, AGENT.id)).includes(BLOCK));
});

test("read_file: a file without rules, or outside the workspace, stays as is", async () => {
  const c = fresh();
  assert.equal(await call(c, "read_file", { path: "lib/b.ts" }), "const b = 1;\n");
  const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-out-")), "x.txt");
  fs.mkdirSync(path.dirname(outside), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(outside), "MIKROBO.md"), "OUTSIDE");
  fs.writeFileSync(outside, "hello");
  c.autoMode = "read"; // a read outside the workspace needs approval: here it is given without asking
  assert.equal(await call(c, "read_file", { path: outside }), "hello");
});

test("read_file: a failed read does not consume the rules", async () => {
  const c = fresh();
  await assert.rejects(call(c, "read_file", { path: "src/missing.ts" }));
  assert.ok((await call(c, "read_file", { path: "src/a.ts" })).includes(BLOCK));
});

test("read_file: rules stay at the top and the offset pointer at the end even with a long file", async () => {
  put("src/long.txt", Array.from({ length: 800 }, (_, i) => `line ${i + 1}`).join("\n"));
  const out = await call(fresh(), "read_file", { path: "src/long.txt" });
  assert.ok(out.startsWith(CONFLICT_NOTE) && out.includes(BLOCK));
  assert.ok(out.endsWith("[lines 1-500 of 800: use offset=501 to continue]"));
});

test("read_file: a huge file does not cut the rules", async () => {
  put("src/huge.txt", "x".repeat(100_000));
  const out = await call(fresh(), "read_file", { path: "src/huge.txt", limit: 1 });
  assert.ok(out.startsWith(CONFLICT_NOTE) && out.includes(BLOCK));
});

test("edit_file and write_file: creating or editing a file shows the rules of its folder", async () => {
  const c = fresh();
  const created = await call(c, "write_file", { path: "src/new/n.ts", content: "x" });
  assert.ok(created.includes(BLOCK) && created.endsWith('File "src/new/n.ts" created'));
  assert.equal(fs.readFileSync(path.join(ws, "src/new/n.ts"), "utf-8"), "x", "the file holds only its content");

  const c2 = fresh();
  const edited = await call(c2, "edit_file", { path: "src/a.ts", old_text: "needle = 2", new_text: "needle = 3" });
  assert.ok(edited.includes(BLOCK) && edited.endsWith('File "src/a.ts" edited'));
  assert.equal(fs.readFileSync(path.join(ws, "src/a.ts"), "utf-8"), "const a = 1;\nconst needle = 3;\n");

  const c3 = fresh();
  const made = await call(c3, "edit_file", { path: "src/e/e.ts", old_text: "", new_text: "y" });
  assert.ok(made.includes(BLOCK) && made.endsWith('created'));
  fs.writeFileSync(path.join(ws, "src/a.ts"), "const a = 1;\nconst needle = 2;\n");
});

test("edit_file: an error neither shows nor consumes the rules", async () => {
  const c = fresh();
  await assert.rejects(call(c, "edit_file", { path: "src/a.ts", old_text: "absent", new_text: "x" }));
  assert.ok((await call(c, "read_file", { path: "src/a.ts" })).includes(BLOCK));
});

test("list_files and search_files: count as reading the folder", async () => {
  const listed = await call(fresh(), "list_files", { path: "src" });
  assert.ok(listed.startsWith(CONFLICT_NOTE) && listed.includes(BLOCK) && listed.includes("a.ts"));

  const found = await call(fresh(), "search_files", { pattern: "needle", path: "src" });
  assert.ok(found.startsWith(CONFLICT_NOTE) && found.includes(BLOCK) && found.includes("src/a.ts:2:const needle"));

  const none = await call(fresh(), "search_files", { pattern: "nonexistent-xyz", path: "src" });
  assert.ok(none.includes(BLOCK) && none.endsWith("No results"));

  fs.mkdirSync(path.join(ws, "src", "empty"), { recursive: true });
  const empty = await call(fresh(), "list_files", { path: "src/empty" });
  assert.ok(empty.includes(BLOCK) && empty.endsWith("Empty folder"));
});

test("list_files and search_files from the project root add no rules", async () => {
  assert.ok(!(await call(fresh(), "list_files", {})).includes("[rules:"));
  assert.ok(!(await call(fresh(), "search_files", { pattern: "needle" })).includes("[rules:"));
});

test("delete_file brings no rules and does not consume them", async () => {
  put("src/to-remove.ts", "x");
  const c = fresh();
  assert.ok(!(await call(c, "delete_file", { path: "src/to-remove.ts" })).includes("[rules:"));
  assert.ok((await call(c, "read_file", { path: "src/a.ts" })).includes(BLOCK));
});

test("file tool descriptions declare the behaviour", () => {
  for (const name of ["read_file", "write_file", "edit_file", "list_files", "search_files"]) {
    assert.ok(files[name].function.description?.includes(RULES_TOOL_NOTE), name);
  }
});
