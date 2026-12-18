import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Conversation, runIn } from "../conversation.js";
import type { SubAgentInfo } from "../agents/registry.js";
import { MAIN_AGENT_ID } from "../agents/constants.js";

// The workspace is fixed when paths.ts is imported: change directory before loading the module.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-ctx-")));
fs.mkdirSync(path.join(ws, "src"), { recursive: true });
fs.writeFileSync(path.join(ws, "MIKROBO.md"), "PROJECT-RULE");
fs.writeFileSync(path.join(ws, "src", "MIKROBO.md"), "SRC-RULE");
fs.mkdirSync(path.join(ws, ".mikrobo", "skills", "demo"), { recursive: true });
fs.writeFileSync(path.join(ws, ".mikrobo", "skills", "demo", "SKILL.md"), "---\ndescription: SKILL-DESCRIPTION\n---\nSKILL-BODY");
process.chdir(ws);
const { systemPromptFor, withRules } = await import("./context.js");
const { resetSession } = await import("../lifecycle.js");
const target = path.join(ws, "src", "x.ts");

test("systemPromptFor: base prompt and project rules, reread on every call", () => {
  assert.ok(systemPromptFor("BASE").startsWith("BASE"));
  assert.ok(systemPromptFor("BASE").includes("PROJECT-RULE"));
  fs.writeFileSync(path.join(ws, "MIKROBO.md"), "NEW-RULE");
  const next = systemPromptFor("BASE");
  assert.ok(next.includes("NEW-RULE") && !next.includes("PROJECT-RULE"));
  fs.writeFileSync(path.join(ws, "MIKROBO.md"), "PROJECT-RULE");
});

test("systemPromptFor: the skill list is in the prompt, without the body", () => {
  const prompt = systemPromptFor("BASE");
  assert.ok(prompt.includes("# Available skills") && prompt.includes("- demo: SKILL-DESCRIPTION"));
  assert.ok(!prompt.includes("SKILL-BODY"));
});

test("withRules: main sees them once, a sub-agent sees them in turn, then no more", () => {
  const conversation = new Conversation("s1");
  runIn(conversation, () => {
    // Without registerSubAgent: emit would write to the real session file, in data/.
    const sub = { id: "agent-test", rulesSeen: new Set<string>() } as unknown as SubAgentInfo;
    conversation.agents.set(sub.id, sub);
    assert.ok(withRules(MAIN_AGENT_ID, target, "T").includes("SRC-RULE"));
    assert.equal(withRules(MAIN_AGENT_ID, target, "T"), "T");
    assert.ok(withRules(sub.id, target, "T").includes("SRC-RULE"), "separate context");
    assert.equal(withRules(sub.id, target, "T"), "T");
  });
});

test("withRules: outside a conversation returns the text without failing", () => {
  assert.equal(withRules(MAIN_AGENT_ID, target, "T"), "T");
});

test("withRules: an unknown agent gets nothing and breaks nothing", () => {
  runIn(new Conversation("s2"), () => assert.equal(withRules("agent-nonexistent", target, "T"), "T"));
});

test("a new session in the same tab shows the rules again", () => {
  const conversation = new Conversation("s3");
  runIn(conversation, () => {
    assert.notEqual(withRules(MAIN_AGENT_ID, target, "T"), "T");
    assert.equal(withRules(MAIN_AGENT_ID, target, "T"), "T");
  });
  resetSession(conversation, "s3b", []);
  runIn(conversation, () => assert.notEqual(withRules(MAIN_AGENT_ID, target, "T"), "T"));
});
