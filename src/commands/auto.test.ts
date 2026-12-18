import { test } from "node:test";
import assert from "node:assert/strict";
import { Conversation } from "../conversation.js";
import { auto } from "./auto.js";

test("/auto turns on reads, /auto yolo everything, /auto off goes back, in the tab that types it", async () => {
  const c = new Conversation("auto-cmd");
  const other = new Conversation("auto-cmd2");
  const run = (args: string) => auto.run(args, { conversation: c });
  assert.match(await run(""), /reads .* approved without asking/);
  assert.equal(c.autoMode, "read");
  assert.match(await run("yolo"), /YOLO/);
  assert.equal(c.autoMode, "yolo");
  assert.match(await run("status"), /YOLO/);
  assert.match(await run("off"), /off/);
  assert.equal(c.autoMode, "off");
  assert.match(await run("maybe"), /Use `\/auto`/);
  assert.equal(c.autoMode, "off");
  assert.equal(other.autoMode, "off");
});
