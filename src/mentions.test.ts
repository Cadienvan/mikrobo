import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { mentionedPaths, withMentions, workspaceFiles } from "./mentions.js";

const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-mentions-")));
const put = (root: string, file: string, text = "x"): void => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};

test("workspaceFiles lists files only, skipping node_modules, .git, the user folder and links", () => {
  const ws = tempDir();
  for (const f of ["b.ts", "src/a.ts", "src/deep/c.md", "node_modules/x/i.js", ".git/HEAD", ".mikrobo-home/config.json", ".env"]) put(ws, f);
  fs.symlinkSync(path.join(ws, "b.ts"), path.join(ws, "link.ts"));
  assert.deepEqual(workspaceFiles(ws, path.join(ws, ".mikrobo-home")), [".env", "b.ts", "src/a.ts", "src/deep/c.md"]);
});

test("workspaceFiles stops at the limit, keeping the shallow files first", () => {
  const ws = tempDir();
  for (const f of ["z.ts", "y.ts", "a/b/c.ts"]) put(ws, f);
  assert.deepEqual(workspaceFiles(ws, "/nowhere", 2), ["y.ts", "z.ts"]);
});

test("mentionedPaths keeps the @paths that exist inside the workspace, without trailing punctuation", () => {
  const ws = tempDir();
  put(ws, "src/a.ts");
  put(ws, "notes.md");
  put(path.dirname(ws), "outside.txt");
  const text = "look at @src/a.ts, then @notes.md. and @missing.ts, @../outside.txt, mail@src/a.ts and @src again @src/a.ts";
  assert.deepEqual(mentionedPaths(text, ws), ["src/a.ts", "notes.md", "src"]);
});

test("withMentions adds a note only when a real path is mentioned", () => {
  const ws = tempDir();
  put(ws, "a.ts");
  assert.equal(withMentions("no files here @nope", ws), "no files here @nope");
  const noted = withMentions("fix @a.ts", ws);
  assert.ok(noted.startsWith("fix @a.ts\n\n[The user referenced these workspace paths with @: a.ts."));
});
