import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CONFLICT_NOTE, LAYER_NOTE, applyRules, composeSystemPrompt, type RuleFile } from "./rules.js";

const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-apply-")));
const put = (file: string, text: string): string => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const rule = (label: string, text: string): RuleFile => ({ path: `/x/${label}`, label, text, truncated: false });

test("composeSystemPrompt: without rules the prompt and the folder-rules note remain", () => {
  const out = composeSystemPrompt("BASE", []);
  assert.equal(out, `BASE\n\n${LAYER_NOTE}`);
  assert.ok(!out.includes("User rules"));
});

test("composeSystemPrompt: with rules, at the end, installation before project", () => {
  const out = composeSystemPrompt("BASE", [rule("installation", "ONE"), rule("project", "TWO")]);
  assert.ok(out.startsWith(`BASE\n\n${LAYER_NOTE}\n\n# User rules\n${CONFLICT_NOTE}`));
  assert.ok(out.indexOf("ONE") < out.indexOf("TWO"));
});

test("applyRules: the first time it prepends the rules, the second it returns the text as is", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "src rule");
  const seen = new Set<string>();
  const args = { workspace: ws, installRoot: tempDir(), seen, target: path.join(ws, "src", "x.ts"), text: "CONTENT" };

  const first = applyRules(args);
  assert.ok(first.startsWith(CONFLICT_NOTE) && first.includes("[rules: src/MIKROBO.md]\nsrc rule"));
  assert.ok(first.endsWith("\n\nCONTENT"), "the rules come before the content");
  assert.equal(applyRules(args), "CONTENT");
});

test("applyRules: each set is independent, so another agent sees them again", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "src rule");
  const make = (seen: Set<string>) => ({ workspace: ws, installRoot: tempDir(), seen, target: path.join(ws, "src", "x.ts"), text: "T" });
  assert.notEqual(applyRules(make(new Set())), "T");
  assert.notEqual(applyRules(make(new Set())), "T");
});

test("applyRules: an inner folder adds only what is missing", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "OUTER");
  put(path.join(ws, "src", "a", "MIKROBO.md"), "INNER");
  const seen = new Set<string>();
  const base = { workspace: ws, installRoot: tempDir(), seen };
  applyRules({ ...base, target: path.join(ws, "src", "x.ts"), text: "T" });
  const out = applyRules({ ...base, target: path.join(ws, "src", "a", "y.ts"), text: "T" });
  assert.ok(out.includes("INNER") && !out.includes("OUTER"));
});

test("applyRules: no rules or outside the workspace, text unchanged and set untouched", () => {
  const ws = tempDir();
  const seen = new Set<string>();
  assert.equal(applyRules({ workspace: ws, installRoot: tempDir(), seen, target: path.join(ws, "x.ts"), text: "T" }), "T");
  assert.equal(applyRules({ workspace: ws, installRoot: tempDir(), seen, target: "/etc/passwd", text: "T" }), "T");
  assert.equal(seen.size, 0);
});

test("applyRules: the installation file inside the workspace is not repeated, but counts as seen", () => {
  const ws = tempDir();
  const installRoot = path.join(ws, "tools", "mikrobo");
  const installFile = put(path.join(installRoot, "MIKROBO.md"), "installation");
  const seen = new Set<string>();
  const out = applyRules({ workspace: ws, installRoot, seen, target: path.join(installRoot, "x.ts"), text: "T" });
  assert.equal(out, "T");
  assert.ok(seen.has(installFile));
});

test("applyRules: an internal error does not break the tool", () => {
  const seen = { has: () => { throw new Error("broken"); } } as unknown as Set<string>;
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "r");
  assert.equal(applyRules({ workspace: ws, installRoot: ws, seen, target: path.join(ws, "src", "x.ts"), text: "T" }), "T");
});
