import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  CONFLICT_NOTE,
  MAX_FILE_CHARS,
  TRUNCATED_MARK,
  ancestorRules,
  baseRules,
  renderRules,
  ruleFileIn,
  type RuleFile,
} from "./rules.js";

// realpath: on some systems the temp folder is itself a link (e.g. /var on macOS).
const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-rules-")));
const put = (file: string, text: string): string => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const file = (over: Partial<RuleFile>): RuleFile => ({ path: "/x/MIKROBO.md", label: "x", text: "t", truncated: false, ...over });

test("ruleFileIn: fallback order MIKROBO.md, AGENTS.md, CLAUDE.md", () => {
  const dir = tempDir();
  put(path.join(dir, "CLAUDE.md"), "c");
  assert.equal(ruleFileIn(dir, "l")?.text, "c");
  put(path.join(dir, "AGENTS.md"), "a");
  assert.equal(ruleFileIn(dir, "l")?.text, "a");
  put(path.join(dir, "MIKROBO.md"), "m");
  assert.equal(ruleFileIn(dir, "l")?.text, "m");
});

test("ruleFileIn: only one file per folder, never two", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "m");
  put(path.join(dir, "AGENTS.md"), "a");
  const found = ruleFileIn(dir, "l")!;
  assert.equal(found.text, "m");
  assert.ok(!found.text.includes("a"));
});

test("ruleFileIn: folder without a file, empty or whitespace-only file", () => {
  const dir = tempDir();
  assert.equal(ruleFileIn(dir, "l"), null);
  put(path.join(dir, "MIKROBO.md"), "  \n\n");
  assert.equal(ruleFileIn(dir, "l"), null);
});

test("ruleFileIn: a symlink or a folder with that name does not count, falls back to the next", () => {
  const dir = tempDir();
  const outside = put(path.join(tempDir(), "other.md"), "outside");
  fs.symlinkSync(outside, path.join(dir, "MIKROBO.md"));
  assert.equal(ruleFileIn(dir, "l"), null);
  put(path.join(dir, "AGENTS.md"), "a");
  assert.equal(ruleFileIn(dir, "l")?.text, "a");

  const other = tempDir();
  fs.mkdirSync(path.join(other, "MIKROBO.md"));
  assert.equal(ruleFileIn(other, "l"), null);
});

test("ruleFileIn: a long file is truncated with the marker", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "a".repeat(MAX_FILE_CHARS + 500));
  const found = ruleFileIn(dir, "l")!;
  assert.equal(found.truncated, true);
  assert.equal(found.text, "a".repeat(MAX_FILE_CHARS) + `\n${TRUNCATED_MARK}`);
});

test("ruleFileIn: a file exactly at the limit is not truncated", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "a".repeat(MAX_FILE_CHARS));
  const found = ruleFileIn(dir, "l")!;
  assert.equal(found.truncated, false);
  assert.equal(found.text.length, MAX_FILE_CHARS);
});

test("ruleFileIn: a huge file is only partly read", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "é".repeat(MAX_FILE_CHARS * 3)); // more bytes than characters
  const found = ruleFileIn(dir, "l")!;
  assert.equal(found.truncated, true);
  assert.equal(found.text, "é".repeat(MAX_FILE_CHARS) + `\n${TRUNCATED_MARK}`);
});

test("baseRules: installation before project, with labels", () => {
  const install = tempDir();
  const project = tempDir();
  put(path.join(install, "MIKROBO.md"), "installation rule");
  put(path.join(project, "AGENTS.md"), "project rule");
  const files = baseRules(install, project);
  assert.deepEqual(files.map((f) => [f.label, f.text]), [
    ["installation", "installation rule"],
    ["project", "project rule"],
  ]);
});

test("baseRules: coinciding roots load the file only once", () => {
  const dir = tempDir();
  put(path.join(dir, "MIKROBO.md"), "one");
  assert.equal(baseRules(dir, dir).length, 1);
  const link = path.join(tempDir(), "link");
  fs.symlinkSync(dir, link);
  assert.equal(baseRules(dir, link).length, 1, "same folder reached via symlink");
});

test("baseRules: a missing level does not remove the other", () => {
  const install = tempDir();
  const project = tempDir();
  put(path.join(project, "MIKROBO.md"), "p");
  assert.deepEqual(baseRules(install, project).map((f) => f.label), ["project"]);
  assert.deepEqual(baseRules(install, install).length, 0);
});

test("ancestorRules: outermost to innermost, workspace excluded", () => {
  const ws = tempDir();
  put(path.join(ws, "MIKROBO.md"), "project"); // level 2, must not be repeated
  put(path.join(ws, "src", "MIKROBO.md"), "src");
  put(path.join(ws, "src", "a", "b", "MIKROBO.md"), "b"); // src/a with no file in between
  const files = ancestorRules(ws, path.join(ws, "src", "a", "b", "x.ts"));
  assert.deepEqual(files.map((f) => [f.label, f.text]), [
    ["src/MIKROBO.md", "src"],
    ["src/a/b/MIKROBO.md", "b"],
  ]);
});

test("ancestorRules: the label uses the name of the file actually found", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "AGENTS.md"), "a");
  assert.deepEqual(ancestorRules(ws, path.join(ws, "src", "x.ts")).map((f) => f.label), ["src/AGENTS.md"]);
});

test("ancestorRules: target in the workspace itself, or a folder, or a nonexistent file", () => {
  const ws = tempDir();
  put(path.join(ws, "MIKROBO.md"), "project");
  put(path.join(ws, "src", "MIKROBO.md"), "src");
  assert.deepEqual(ancestorRules(ws, path.join(ws, "x.ts")), []);
  assert.deepEqual(ancestorRules(ws, ws), []);
  assert.equal(ancestorRules(ws, path.join(ws, "src")).length, 1, "a folder counts as itself");
  assert.equal(ancestorRules(ws, path.join(ws, "src", "new", "x.ts")).length, 1, "files and folders not created yet");
});

test("ancestorRules: a target outside the workspace returns nothing", () => {
  const ws = tempDir();
  const outside = tempDir();
  put(path.join(outside, "MIKROBO.md"), "outside");
  assert.deepEqual(ancestorRules(ws, path.join(outside, "x.ts")), []);
  assert.deepEqual(ancestorRules(ws, path.join(ws, "..", path.basename(outside), "x.ts")), []);
});

test("ancestorRules: a symlink does not bring rules from outside", () => {
  const ws = tempDir();
  const outside = tempDir();
  put(path.join(outside, "MIKROBO.md"), "outside");
  fs.symlinkSync(outside, path.join(ws, "link"));
  assert.deepEqual(ancestorRules(ws, path.join(ws, "link", "x.ts")), []);
});

test("ancestorRules: a symlink inside the workspace is followed and the rules are the real ones", () => {
  const ws = tempDir();
  put(path.join(ws, "real", "MIKROBO.md"), "real");
  fs.symlinkSync(path.join(ws, "real"), path.join(ws, "alias"));
  const files = ancestorRules(ws, path.join(ws, "alias", "x.ts"));
  assert.deepEqual(files.map((f) => f.label), ["real/MIKROBO.md"]);
  assert.equal(files[0].path, path.join(ws, "real", "MIKROBO.md"));
});

test("ancestorRules: a workspace given via symlink works the same", () => {
  const ws = tempDir();
  put(path.join(ws, "src", "MIKROBO.md"), "src");
  const link = path.join(tempDir(), "ws-link");
  fs.symlinkSync(ws, link);
  assert.equal(ancestorRules(link, path.join(link, "src", "x.ts")).length, 1);
});

test("renderRules: no files, no text", () => {
  assert.equal(renderRules([]), "");
});

test("renderRules: conflict note only once, blocks in the given order", () => {
  const out = renderRules([file({ label: "installation", text: "one" }), file({ label: "project", text: "two" })]);
  assert.equal(out, `${CONFLICT_NOTE}\n\n[rules: installation]\none\n\n[rules: project]\ntwo`);
  assert.equal(out.split(CONFLICT_NOTE).length, 2);
});

test("renderRules: over the cap the most general is cut and the most specific kept", () => {
  const out = renderRules(
    [file({ label: "general", text: "g".repeat(100) }), file({ label: "specific", text: "s".repeat(60) })],
    120,
  );
  assert.ok(out.includes("s".repeat(60)), "the most specific is whole");
  assert.ok(out.includes("g".repeat(60) + `\n${TRUNCATED_MARK}`), "the general one gets what is left");
  assert.ok(!out.includes("g".repeat(61)));
});

test("renderRules: if the budget runs out, the most general do not appear", () => {
  const out = renderRules(
    [file({ label: "general", text: "g" }), file({ label: "specific", text: "s".repeat(50) })],
    50,
  );
  assert.ok(out.includes("[rules: specific]"));
  assert.ok(!out.includes("[rules: general]"));
});

// As root permissions do not block reading: the test only applies to a normal user.
test("ruleFileIn: an unreadable file is ignored and does not fall back to the next", { skip: process.getuid?.() === 0 }, () => {
  const dir = tempDir();
  const unreadable = put(path.join(dir, "MIKROBO.md"), "m");
  put(path.join(dir, "AGENTS.md"), "a");
  fs.chmodSync(unreadable, 0o000);
  const warn = console.warn;
  const messages: string[] = [];
  console.warn = (m: string) => void messages.push(m);
  try {
    assert.equal(ruleFileIn(dir, "l"), null);
    assert.equal(ruleFileIn(dir, "l"), null);
  } finally {
    console.warn = warn;
    fs.chmodSync(unreadable, 0o644);
  }
  assert.equal(messages.length, 1, "the warning appears only once");
});
