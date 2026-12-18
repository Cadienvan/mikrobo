import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Conversation } from "../conversation.js";

// The workspace is fixed when paths.ts is imported: change directory before loading the command and the tool.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-cmd-skills-")));
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(ws, rel)), { recursive: true });
  fs.writeFileSync(path.join(ws, rel), text);
};
process.chdir(ws);
const { runCommand } = await import("./index.js");
const tools = (await import("../tools/index.js")).default;
const ctx = { conversation: {} as Conversation };

test("/skills: with no skills explains where to create them", async () => {
  assert.match((await runCommand("/skills", ctx))!, /No skills/);
});

test("/skills: lists the valid ones and reports problems", async () => {
  put(".mikrobo/skills/demo/SKILL.md", "---\ndescription: does a demo\n---\nbody");
  put(".mikrobo/skills/broken/SKILL.md", "---\nname: broken\n---\nbody");
  put(".mikrobo/skills/hinted/SKILL.md", "---\ndescription: takes a file\nargument-hint: <file> [--dry-run]\n---\nbody");
  const out = (await runCommand("/skills", ctx))!;
  assert.match(out, /`\/demo` · project · does a demo/);
  assert.match(out, /`\/hinted <file> \[--dry-run\]` · project · takes a file/);
  assert.match(out, /Problems:\n- project\/broken: missing description/);
});

test("/help documents /skills", async () => {
  assert.match((await runCommand("/help", ctx))!, /`\/skills`/);
});

test("skill_load is in the tool registry, for main and for sub-agents", async () => {
  assert.ok(tools.skill_load);
  const { AGENT_TOOLS_FOR_MAIN } = await import("../tools/agents/main-only.js");
  assert.ok(!AGENT_TOOLS_FOR_MAIN.includes("skill_load"));
});

test("skill_load: body, folder and supporting files; error for an unknown one", async () => {
  put(".mikrobo/skills/demo/extra.md", "x");
  const signal = new AbortController().signal;
  const out = await tools.skill_load.exec({ name: "demo" }, { agentId: "main", signal });
  assert.ok(out.startsWith("[skill: demo · project]\nFolder: " + path.join(ws, ".mikrobo/skills/demo")));
  assert.ok(out.includes("Supporting files (read them with read_file if needed): extra.md"));
  assert.ok(out.includes("\n\nbody\n\n[end of skill]"));
  assert.match(out, /A skill is not a tool: there is nothing to call to run it/, "the model is told to carry it out, not to look for a way to run it");
  await assert.rejects(tools.skill_load.exec({ name: "nope" }, { agentId: "main", signal }), /Unknown skill: "nope"\. Available: demo/);
});

test("skill_list: lists the skills with scope, description and folder, and the problems", async () => {
  const signal = new AbortController().signal;
  const out = await tools.skill_list.exec({}, { agentId: "main", signal });
  assert.match(out, /^\d+ skills?:/);
  assert.ok(out.includes(`- demo · project · does a demo\n  folder: ${path.join(ws, ".mikrobo/skills/demo")}`));
  assert.match(out, /Problems:\n- project\/broken: missing description/);
});
