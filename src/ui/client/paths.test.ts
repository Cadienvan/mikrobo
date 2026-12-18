import { test } from "node:test";
import assert from "node:assert/strict";
import { tildePath } from "./paths.js";

test("tildePath shortens only the home folder itself and what is under it", () => {
  assert.equal(tildePath("/Users/ada/code/mikrobo", "/Users/ada"), "~/code/mikrobo");
  assert.equal(tildePath("/Users/ada", "/Users/ada/"), "~");
  assert.equal(tildePath("/Users/adam/code", "/Users/ada"), "/Users/adam/code");
  assert.equal(tildePath("/srv/app", "/Users/ada"), "/srv/app");
  assert.equal(tildePath("/srv/app", ""), "/srv/app");
});
