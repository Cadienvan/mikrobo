import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

const darwin = process.platform === "darwin";
// Seatbelt cannot be applied from inside another sandbox (or a container): those tests need a real macOS session.
const seatbelt = darwin && spawnSync("/usr/bin/sandbox-exec", ["-p", "(version 1)(allow default)", "/usr/bin/true"]).status === 0;

// The workspace is fixed when paths.ts is imported: change directory before loading the sandbox.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-sandbox-")));
process.chdir(ws);
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-sandbox-home-")));
process.env.MIKROBO_HOME = home;
const { profile, runSandboxed, sandboxNote } = await import("./sandbox.js");
const signal = new AbortController().signal;
const bash = (command: string, unsandboxed = false) => runSandboxed("/bin/bash", ["-c", command], signal, { unsandboxed });

test("sandboxNote fires on a sandbox-style denial and stays silent otherwise", () => {
  assert.match(sandboxNote("touch: x: Operation not permitted"), /unsandboxed: true and a reason/);
  assert.equal(sandboxNote("ls: nope: No such file or directory"), "");
  assert.equal(sandboxNote(""), "");
});

test("a sandboxed denial carries the note; a success or another failure does not", { skip: !seatbelt }, async () => {
  const probe = path.join(os.homedir(), ".mikrobo-sandbox-probe");
  const denied = await bash(`touch ${probe}`);
  assert.match(denied, /Operation not permitted/);
  assert.match(denied, /--- note ---/);
  assert.equal(fs.existsSync(probe), false, "nothing was written outside the workspace");
  assert.doesNotMatch(await bash("echo hi"), /--- note ---/);
  assert.doesNotMatch(await bash("ls /nonexistent-dir"), /--- note ---/);
});

test("unsandboxed runs get the full environment", { skip: !darwin }, async () => {
  process.env.MIKROBO_SANDBOX_PROBE = "secret-value";
  try {
    const outside = await bash("printenv MIKROBO_SANDBOX_PROBE", true);
    assert.match(outside, /exit code: 0/);
    assert.match(outside, /secret-value/);
    assert.doesNotMatch(outside, /--- note ---/);
  } finally {
    delete process.env.MIKROBO_SANDBOX_PROBE;
  }
});

test("sandboxed runs get the minimal environment", { skip: !seatbelt }, async () => {
  process.env.MIKROBO_SANDBOX_PROBE = "secret-value";
  try {
    const inside = await bash("printenv MIKROBO_SANDBOX_PROBE");
    assert.match(inside, /exit code: 1/, "the variable is not there");
    assert.doesNotMatch(inside, /secret-value/);
  } finally {
    delete process.env.MIKROBO_SANDBOX_PROBE;
  }
});

test("an unsandboxed run still has the timeout machinery: it is stopped with the signal", { skip: !darwin }, async () => {
  const controller = new AbortController();
  const running = runSandboxed("/bin/bash", ["-c", "sleep 30"], controller.signal, { unsandboxed: true });
  setTimeout(() => controller.abort(), 100);
  assert.match(await running, /exit code: stopped by the user/);
});

test("leaving the sandbox is refused where there is none", { skip: darwin }, async () => {
  await assert.rejects(bash("echo hi", true), /no sandbox/);
});

test("the profile closes .git itself, .git/hooks and .git/config to writing", () => {
  for (const network of [false, true]) {
    const p = profile(network);
    assert.match(p, /\(literal \(string-append \(param "WORKSPACE"\) "\/\.git"\)\)/);
    assert.match(p, /\(subpath \(string-append \(param "WORKSPACE"\) "\/\.git\/hooks"\)\)/);
    assert.match(p, /\(literal \(string-append \(param "WORKSPACE"\) "\/\.git\/config"\)\)/);
  }
});

test("a sandboxed command cannot rename or replace .git, nor touch its hooks and config, but can write inside it", { skip: !seatbelt }, async () => {
  fs.mkdirSync(path.join(ws, ".git", "hooks"), { recursive: true });
  fs.writeFileSync(path.join(ws, ".git", "config"), "[core]\n");
  try {
    assert.match(await bash("echo x > .git/hooks/pre-commit"), /Operation not permitted/);
    assert.match(await bash("echo x >> .git/config"), /Operation not permitted/);
    assert.match(await bash("mv .git .git_old"), /Operation not permitted/);
    assert.equal(fs.statSync(path.join(ws, ".git")).isDirectory(), true, ".git is still the folder");
    assert.equal(fs.existsSync(path.join(ws, ".git_old")), false);
    assert.match(await bash("rm -rf .git; echo 'gitdir: elsewhere' > .git"), /Operation not permitted/);
    assert.equal(fs.statSync(path.join(ws, ".git")).isDirectory(), true, ".git was not replaced by a file");
    assert.match(await bash("echo ref > .git/probe && cat .git/probe"), /exit code: 0/);
  } finally {
    fs.rmSync(path.join(ws, ".git"), { recursive: true, force: true });
  }
});

test("the profile keeps commands out of MIKROBO's own folder, for reading and writing, with or without network", () => {
  for (const network of [false, true]) {
    assert.match(profile(network), /\(deny file-read\* file-write\*\s+\(subpath \(param "USER_DIR"\)\)\)/);
  }
});

test("a sandboxed command can neither read nor write MIKROBO's own folder", { skip: !seatbelt }, async () => {
  fs.writeFileSync(path.join(home, "config.json"), "API-KEY");
  assert.match(await bash(`cat ${home}/config.json`), /Operation not permitted/);
  assert.match(await bash(`echo x > ${home}/new.json`), /Operation not permitted/);
  assert.equal(fs.existsSync(path.join(home, "new.json")), false);
});
