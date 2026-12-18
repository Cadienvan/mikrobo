import { test } from "node:test";
import assert from "node:assert/strict";
import { bashExit, describeTool, toolKind } from "./tools.js";

test("describeTool labels", () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ["edit_file", { path: "a.ts", old_text: "x", new_text: "y" }, "Edit a.ts"],
    ["edit_file", { path: "a.ts", new_text: "y" }, "Create a.ts"],
    ["edit_file", { path: "a.ts", old_texts: ["a", "b"], new_texts: ["c", "d"] }, "Edit a.ts (2 edits)"],
    ["write_file", { path: "b" }, "Write b"],
    ["delete_file", { path: "b" }, "Delete b"],
    ["read_file", { path: "b" }, "Read b"],
    ["search_files", { pattern: "foo", path: "src" }, "Search foo in src"],
    ["search_files", { pattern: "foo" }, "Search foo"],
    ["list_files", {}, "List ."],
    ["bash", { command: "npm   test\n--x" }, "Bash: npm test --x"],
    ["run_code", { runner: "node", target: "a.js" }, "Run node a.js"],
    ["agent_spawn", { tier: "low" }, "Spawn agent (low)"],
    ["agent_spawn", {}, "Spawn agent"],
    ["agent_send", { to: "a1" }, "Message → a1"],
    ["agent_reopen", { id: "a1" }, "Reopen a1"],
    ["agent_kill", { id: "a1" }, "Stop a1"],
    ["agent_list", {}, "List agents"],
    ["session_send", { to: "b2" }, "Message → session b2"],
    ["session_send", { to: "b2", end: true }, "Message → session b2 (end)"],
    ["session_list", {}, "List sessions"],
    ["skill_create", { name: "notes" }, "Create skill notes"],
    ["skill_update", { name: "notes" }, "Update skill notes"],
    ["skill_delete", { name: "notes" }, "Delete skill notes"],
    ["skill_list", {}, "List skills"],
    ["web_fetch", { url: "https://x" }, "Web: https://x"],
    ["question", { text: "why?" }, "Question: why?"],
    ["sleep", { seconds: 5 }, "Sleep 5s"],
    ["mcp__x", {}, "mcp__x"],
  ];
  for (const [name, args, label] of cases) assert.equal(describeTool(name, args), label, name);
  assert.equal(describeTool("bash", { command: "x".repeat(100) }).length, "Bash: ".length + 71);
});

test("toolKind", () => {
  assert.deepEqual(["bash", "run_code", "edit_file", "web_fetch", "agent_spawn", "session_send", "foo"].map(toolKind), ["terminal", "terminal", "edit", "web", "agent", "agent", "other"]);
});

test("bashExit reads the first line of a sandbox result", () => {
  assert.deepEqual(bashExit("exit code: 0\n--- stdout ---"), { code: "0", ok: true });
  assert.deepEqual(bashExit("exit code: 1\n"), { code: "1", ok: false });
  assert.deepEqual(bashExit("exit code: timeout (over 60s)\n"), { code: "timeout", ok: false });
  assert.deepEqual(bashExit("exit code: error\n--- stderr ---"), { code: "error", ok: false });
  assert.equal(bashExit("Denied by the user."), null);
  assert.equal(bashExit(""), null);
  assert.equal(bashExit(null), null);
});
