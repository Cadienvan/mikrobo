import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createStore, setAnalytics } from "../analytics/store.js";
import { analyticsCommand } from "./analytics.js";
import { Conversation } from "../conversation.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-analytics-cmd-"));
const store = createStore(path.join(dir, "analytics.db"));
setAnalytics(store);
const run = (args: string) => analyticsCommand.run(args, { conversation: new Conversation("s-cmd") });

test("without data it says so", async () => assert.match(await run(""), /No data/));

test("shows totals, top tools, folders and sessions", async () => {
  store.recordCall({ session: "abc123", workspace: "/w/a", agent: "main", model: "m1", input: 1500, output: 20 });
  store.recordTool({ session: "abc123", workspace: "/w/a", agent: "main", tool: "bash", ok: false });
  const out = await run("");
  assert.match(out, /1 calls · in 1\.5K · out 20 · 1 tool calls/);
  assert.match(out, /Top tools: bash 1 \(1 failed\)/);
  assert.match(out, /`\/w\/a` · 1 sessions/);
  assert.match(out, /`abc123`.*m1/);
});

test("--from and --to filter and are echoed", async () => {
  const out = await run("--from 2999-01-01");
  assert.match(out, /No data \(2999-01-01 → today\)/);
  assert.match(await run("--to 2000-01-01"), /No data \(start → 2000-01-01\)/);
});

test("off and on toggle collection; the report warns while off", async () => {
  assert.equal(await run("off"), "Analytics collection is off.");
  assert.equal(store.isEnabled(), false);
  assert.match(await run(""), /^Collection is off/);
  assert.equal(await run("on"), "Analytics collection is on.");
  assert.equal(store.isEnabled(), true);
});

test("bad input is an error, not a silent report", async () => {
  await assert.rejects(run("sideways"), /Unknown argument: sideways/);
  await assert.rejects(run("--from"), /Missing value for --from/);
  await assert.rejects(run("--from nope"), /YYYY-MM-DD/);
  await assert.rejects(run("off --from 2026-01-01"), /without dates/);
});

test("sessions beyond the cap are summarised", async () => {
  for (let i = 0; i < 12; i++) store.recordCall({ session: `x${i}`, workspace: "/w/many", agent: "main", model: "m", input: 1, output: 1 });
  assert.match(await run(""), /… and 2 more/);
});
