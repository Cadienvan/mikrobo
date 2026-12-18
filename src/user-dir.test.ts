import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ensureUserDir } from "./user-dir.js";

test("ensureUserDir creates the folder and its data folder for the owner only, and tightens one that already exists", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-userdir-")));
  const dir = path.join(root, "nested", ".mikrobo");
  ensureUserDir(dir);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(dir, "data")).mode & 0o777, 0o700);

  const loose = path.join(root, "loose");
  fs.mkdirSync(loose, { mode: 0o755 });
  ensureUserDir(loose);
  assert.equal(fs.statSync(loose).mode & 0o777, 0o700);
});
