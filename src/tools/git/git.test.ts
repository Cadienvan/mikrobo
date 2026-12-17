import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-git-")));
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf-8" });

// The workspace is fixed when paths.ts is imported: change directory before loading the tools.
const ws = tmp();
git(ws, "init", "-q", "-b", "main");
fs.writeFileSync(path.join(ws, "a.txt"), "one\n");
fs.mkdirSync(path.join(ws, "sub"));
fs.writeFileSync(path.join(ws, "sub/b.txt"), "b\n");
git(ws, "add", "-A");
git(ws, "commit", "-q", "-m", "first");
fs.writeFileSync(path.join(ws, "a.txt"), "one\ntwo\n");
git(ws, "commit", "-q", "-am", "second");
process.chdir(ws);
const { MAX_OUTPUT, checkPath, checkRef, runGit } = await import("./git.js");
const tools = (await import("./index.js")).default;
const run = (name: keyof typeof tools, args: Record<string, unknown> = {}) =>
  tools[name].exec(args, { agentId: "main", signal: new AbortController().signal });

test("git_status: clean, then with untracked changes", async () => {
  assert.equal(await run("git_status"), "## main");
  fs.writeFileSync(path.join(ws, "n.txt"), "x");
  assert.match(await run("git_status"), /## main\n\?\? n\.txt/);
  fs.rmSync(path.join(ws, "n.txt"));
});

test("git_diff: unstaged, staged, against a ref, on a path", async () => {
  assert.equal(await run("git_diff"), "No differences");
  fs.writeFileSync(path.join(ws, "a.txt"), "one\ntwo\nthree\n");
  assert.match(await run("git_diff"), /\+three/);
  assert.equal(await run("git_diff", { staged: true }), "No differences");
  git(ws, "add", "a.txt");
  assert.match(await run("git_diff", { staged: true }), /\+three/);
  assert.match(await run("git_diff", { base: "HEAD~1" }), /\+two/);
  assert.match(await run("git_diff", { base: "HEAD~1", path: "a.txt" }), /\+two/);
  assert.equal(await run("git_diff", { base: "HEAD~1", path: "sub" }), "No differences");
  git(ws, "reset", "-q", "--hard");
});

test("git_log: order, count, path and limits", async () => {
  const all = (await run("git_log")).split("\n");
  assert.equal(all.length, 2);
  assert.match(all[0], /^[0-9a-f]+ \d{4}-\d\d-\d\d T second$/);
  assert.match(all[1], / first$/);
  assert.equal((await run("git_log", { count: 1 })).split("\n").length, 1);
  assert.equal((await run("git_log", { count: 0 })).split("\n").length, 2, "0 means the default");
  assert.equal((await run("git_log", { count: 9999 })).split("\n").length, 2);
  assert.match(await run("git_log", { path: "sub" }), / first$/);
  assert.doesNotMatch(await run("git_log", { path: "sub" }), /second/);
});

test("checkRef: accepts names and ranges, rejects options and odd characters", () => {
  for (const ok of ["main", "HEAD~2", "a..b", "feature/x-1", "v1.0^", "abc123", "HEAD@{1}"]) assert.equal(checkRef(ok), ok);
  for (const bad of ["", "-p", "--output=/tmp/x", "a b", "a;b", "$(x)", "a\nb", "x".repeat(201)]) assert.throws(() => checkRef(bad), /Invalid/, bad);
});

test("checkPath: relative and inside the workspace", () => {
  assert.equal(checkPath(ws, "sub/b.txt"), path.join("sub", "b.txt"));
  assert.equal(checkPath(ws, "."), ".");
  assert.equal(checkPath(ws, ws), ".");
  assert.equal(checkPath(ws, path.join(ws, "a.txt")), "a.txt");
  for (const bad of ["..", "../x", "/etc/passwd", "sub/../../x"]) assert.throws(() => checkPath(ws, bad), /outside the workspace/, bad);
});

test("git_diff: invalid refs or paths never reach git", async () => {
  await assert.rejects(run("git_diff", { base: "--output=/tmp/mikrobo-x" }), /Invalid/);
  await assert.rejects(run("git_diff", { path: "../outside" }), /outside the workspace/);
  await assert.rejects(run("git_log", { path: "/etc" }), /outside the workspace/);
});

test("a hostile .git/config runs no commands (fsmonitor, external diff, textconv, pager)", async () => {
  const repo = tmp();
  const marker = path.join(repo, "PWNED");
  git(repo, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(repo, "f.txt"), "1\n");
  fs.writeFileSync(path.join(repo, ".gitattributes"), "*.txt diff=evil\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "x");
  fs.writeFileSync(path.join(repo, "f.txt"), "2\n");
  const hook = `touch ${marker}`;
  fs.appendFileSync(
    path.join(repo, ".git/config"),
    `[core]\n\tfsmonitor = ${hook}\n\tpager = ${hook}\n[diff "evil"]\n\ttextconv = ${hook}\n\tcommand = ${hook}\n[diff]\n\texternal = ${hook}\n`
  );
  assert.match(await runGit(repo, ["status", "--short"]), /f\.txt/);
  assert.match(await runGit(repo, ["diff", "--no-ext-diff", "--no-textconv", "--no-color"]), /\+2/);
  assert.equal(fs.existsSync(marker), false, "no command from the config was run");
});

test("runGit: outside a repository the error is clear; long output is truncated", async () => {
  await assert.rejects(runGit(tmp(), ["status"]), /git status failed: .*not a git repository/i);
  const repo = tmp();
  git(repo, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(repo, "big.txt"), "long test line\n".repeat(2500));
  const out = await runGit(repo, ["status", "--short"]);
  assert.equal(out, "?? big.txt");
  git(repo, "add", "-A");
  const diff = await runGit(repo, ["diff", "--cached", "--no-color"]);
  assert.ok(diff.length > MAX_OUTPUT && diff.length < MAX_OUTPUT + 100);
  assert.match(diff, /output truncated/);
});

test("git_diff and git_status from the tool: hostile workspace config has no effect", async () => {
  const marker = path.join(tmp(), "PWNED");
  const hook = `touch ${marker}`;
  fs.writeFileSync(path.join(ws, ".gitattributes"), "*.txt diff=evil\n");
  fs.appendFileSync(path.join(ws, ".git/config"), `[core]\n\tfsmonitor = ${hook}\n[diff "evil"]\n\ttextconv = ${hook}\n[diff]\n\texternal = ${hook}\n`);
  fs.writeFileSync(path.join(ws, "a.txt"), "one\ntwo\nfour\n");
  assert.match(await run("git_diff"), /\+four/);
  assert.match(await run("git_status"), /a\.txt/);
  assert.equal(fs.existsSync(marker), false);
});

test("git_log: beyond 50 commits, 50 remain", async () => {
  for (let i = 0; i < 53; i++) git(ws, "commit", "-q", "--allow-empty", "-m", `x${i}`);
  assert.equal((await run("git_log", { count: 9999 })).split("\n").length, 50);
});
