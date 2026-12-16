import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-search-")));
process.chdir(root); // WORKSPACE si fissa all'import
const { default: tool } = await import("./search.js");

const search = (args: Record<string, unknown>) => tool.exec(args, { agentId: "a", signal: new AbortController().signal });
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};

write("app/[id]/perché.ts", "uno\nAGO qui\n");
write("app/nota.md", "AGO nota\n");
write(".env", "AGO segreto\n");
write("ignorata/x.ts", "AGO ignorato\n");
write(".gitignore", "ignorata\n");

const common = async () => {
  assert.equal(await search({ pattern: "AGO", path: "app/[id]", glob: "*.ts" }), "app/[id]/perché.ts:2:AGO qui");
  assert.equal(await search({ pattern: "AGO", path: "app/nota.md" }), "app/nota.md:1:AGO nota");
  assert.equal(await search({ pattern: "ago qui", ignore_case: true }), "app/[id]/perché.ts:2:AGO qui");
  assert.equal(await search({ pattern: "--help" }), "Nessun risultato");
  assert.doesNotMatch(await search({ pattern: "AGO" }), /segreto/);
  await assert.rejects(async () => search({ pattern: "(" }));
  await assert.rejects(async () => search({ pattern: "x", path: "manca" }), /non esiste/);
};

test("fuori da un repository cerca con grep", async () => {
  await common();
  assert.match(await search({ pattern: "AGO" }), /ignorata\/x\.ts/);
});

test("un file non leggibile non nasconde gli altri risultati", async () => {
  write("app/chiuso.ts", "AGO\n");
  fs.chmodSync(path.join(root, "app/chiuso.ts"), 0);
  assert.match(await search({ pattern: "AGO", path: "app" }), /nota\.md/);
  fs.rmSync(path.join(root, "app/chiuso.ts"));
});

test("in un repository salta i file ignorati, ma li cerca se indicati", async () => {
  execFileSync("git", ["init", "-q"], { cwd: root });
  await common();
  assert.doesNotMatch(await search({ pattern: "AGO" }), /ignorata/);
  assert.equal(await search({ pattern: "AGO", path: "ignorata" }), "ignorata/x.ts:1:AGO ignorato");
});
