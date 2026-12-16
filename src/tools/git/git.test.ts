import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-git-")));
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf-8" });

// Il workspace si fissa all'import di paths.ts: si cambia cartella prima di caricare i tool.
const ws = tmp();
git(ws, "init", "-q", "-b", "main");
fs.writeFileSync(path.join(ws, "a.txt"), "uno\n");
fs.mkdirSync(path.join(ws, "sub"));
fs.writeFileSync(path.join(ws, "sub/b.txt"), "b\n");
git(ws, "add", "-A");
git(ws, "commit", "-q", "-m", "primo");
fs.writeFileSync(path.join(ws, "a.txt"), "uno\ndue\n");
git(ws, "commit", "-q", "-am", "secondo");
process.chdir(ws);
const { MAX_OUTPUT, checkPath, checkRef, runGit } = await import("./git.js");
const tools = (await import("./index.js")).default;
const run = (name: keyof typeof tools, args: Record<string, unknown> = {}) =>
  tools[name].exec(args, { agentId: "main", signal: new AbortController().signal });

test("git_status: pulito, poi con modifiche non tracciate", async () => {
  assert.equal(await run("git_status"), "## main");
  fs.writeFileSync(path.join(ws, "n.txt"), "x");
  assert.match(await run("git_status"), /## main\n\?\? n\.txt/);
  fs.rmSync(path.join(ws, "n.txt"));
});

test("git_diff: non in stage, in stage, contro un riferimento, su un percorso", async () => {
  assert.equal(await run("git_diff"), "Nessuna differenza");
  fs.writeFileSync(path.join(ws, "a.txt"), "uno\ndue\ntre\n");
  assert.match(await run("git_diff"), /\+tre/);
  assert.equal(await run("git_diff", { staged: true }), "Nessuna differenza");
  git(ws, "add", "a.txt");
  assert.match(await run("git_diff", { staged: true }), /\+tre/);
  assert.match(await run("git_diff", { base: "HEAD~1" }), /\+due/);
  assert.match(await run("git_diff", { base: "HEAD~1", path: "a.txt" }), /\+due/);
  assert.equal(await run("git_diff", { base: "HEAD~1", path: "sub" }), "Nessuna differenza");
  git(ws, "reset", "-q", "--hard");
});

test("git_log: ordine, conteggio, percorso e limiti", async () => {
  const all = (await run("git_log")).split("\n");
  assert.equal(all.length, 2);
  assert.match(all[0], /^[0-9a-f]+ \d{4}-\d\d-\d\d T secondo$/);
  assert.match(all[1], / primo$/);
  assert.equal((await run("git_log", { count: 1 })).split("\n").length, 1);
  assert.equal((await run("git_log", { count: 0 })).split("\n").length, 2, "0 vale il predefinito");
  assert.equal((await run("git_log", { count: 9999 })).split("\n").length, 2);
  assert.match(await run("git_log", { path: "sub" }), / primo$/);
  assert.doesNotMatch(await run("git_log", { path: "sub" }), /secondo/);
});

test("checkRef: accetta nomi e intervalli, rifiuta opzioni e caratteri strani", () => {
  for (const ok of ["main", "HEAD~2", "a..b", "feature/x-1", "v1.0^", "abc123", "HEAD@{1}"]) assert.equal(checkRef(ok), ok);
  for (const bad of ["", "-p", "--output=/tmp/x", "a b", "a;b", "$(x)", "a\nb", "x".repeat(201)]) assert.throws(() => checkRef(bad), /non valido/, bad);
});

test("checkPath: relativo e dentro la cartella di lavoro", () => {
  assert.equal(checkPath(ws, "sub/b.txt"), path.join("sub", "b.txt"));
  assert.equal(checkPath(ws, "."), ".");
  assert.equal(checkPath(ws, ws), ".");
  assert.equal(checkPath(ws, path.join(ws, "a.txt")), "a.txt");
  for (const bad of ["..", "../x", "/etc/passwd", "sub/../../x"]) assert.throws(() => checkPath(ws, bad), /fuori dalla cartella/, bad);
});

test("git_diff: riferimenti o percorsi non validi non arrivano a git", async () => {
  await assert.rejects(run("git_diff", { base: "--output=/tmp/mikrobo-x" }), /non valido/);
  await assert.rejects(run("git_diff", { path: "../fuori" }), /fuori dalla cartella/);
  await assert.rejects(run("git_log", { path: "/etc" }), /fuori dalla cartella/);
});

test("un .git/config ostile non fa eseguire comandi (fsmonitor, diff esterno, textconv, pager)", async () => {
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
  assert.equal(fs.existsSync(marker), false, "nessun comando del config è stato eseguito");
});

test("runGit: fuori da un repository l'errore è chiaro; l'output lungo viene troncato", async () => {
  await assert.rejects(runGit(tmp(), ["status"]), /git status fallito: .*not a git repository/i);
  const repo = tmp();
  git(repo, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(repo, "big.txt"), "riga lunga di prova\n".repeat(2500));
  const out = await runGit(repo, ["status", "--short"]);
  assert.equal(out, "?? big.txt");
  git(repo, "add", "-A");
  const diff = await runGit(repo, ["diff", "--cached", "--no-color"]);
  assert.ok(diff.length > MAX_OUTPUT && diff.length < MAX_OUTPUT + 100);
  assert.match(diff, /output troncato/);
});

test("git_diff e git_status dal tool: config ostile del workspace senza effetti", async () => {
  const marker = path.join(tmp(), "PWNED");
  const hook = `touch ${marker}`;
  fs.writeFileSync(path.join(ws, ".gitattributes"), "*.txt diff=evil\n");
  fs.appendFileSync(path.join(ws, ".git/config"), `[core]\n\tfsmonitor = ${hook}\n[diff "evil"]\n\ttextconv = ${hook}\n[diff]\n\texternal = ${hook}\n`);
  fs.writeFileSync(path.join(ws, "a.txt"), "uno\ndue\nquattro\n");
  assert.match(await run("git_diff"), /\+quattro/);
  assert.match(await run("git_status"), /a\.txt/);
  assert.equal(fs.existsSync(marker), false);
});

test("git_log: oltre 50 commit ne restano 50", async () => {
  for (let i = 0; i < 53; i++) git(ws, "commit", "-q", "--allow-empty", "-m", `x${i}`);
  assert.equal((await run("git_log", { count: 9999 })).split("\n").length, 50);
});
