import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MAX_RUNS, NewSchedule, Schedule, createStore } from "./store.js";

const STORE_URL = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "store.js")).href;
const T0 = Date.UTC(2026, 11, 16, 12, 0, 0);
const WS = "/work/a";
const never = () => false;

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-schedules-"));
const input = (over: Partial<NewSchedule> = {}): NewSchedule => ({
  prompt: "do something",
  cadence: "1h",
  autoDestroy: false,
  reuseTab: false,
  workspace: WS,
  model: "m",
  ...over,
});
const entry = (over: Partial<Schedule>): Schedule => ({
  id: "aaaaaaaa",
  prompt: "p",
  cadence: "1h",
  status: "active",
  autoDestroy: false,
  reuseTab: false,
  workspace: WS,
  model: "m",
  anchorAt: T0,
  nextRunAt: T0 + 3_600_000,
  runs: 0,
  ...over,
});
const writeEntries = (dir: string, entries: Schedule[]) => fs.writeFileSync(path.join(dir, "schedules.json"), JSON.stringify(entries));
const readEntries = (dir: string): Schedule[] => JSON.parse(fs.readFileSync(path.join(dir, "schedules.json"), "utf-8"));
const failsWith = (fn: () => unknown, pattern: RegExp) => assert.rejects(async () => fn(), pattern);

function runChild(script: string, ...args: string[]): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", script, ...args]);
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

async function deadPid(): Promise<number> {
  const child = spawn(process.execPath, ["-e", ""]);
  await new Promise((resolve) => child.on("close", resolve));
  return child.pid!;
}

test("without a file the list is empty and nothing is written", () => {
  const dir = tempDir();
  assert.deepEqual(createStore(dir).list(), []);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("create saves the entry with a hex id, anchor and first run one interval later", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const created = await store.create(input({ effort: "high", tier: "medium" }), T0);
  assert.match(created.id, /^[0-9a-f]{8}$/);
  assert.equal(created.status, "active");
  assert.equal(created.anchorAt, T0);
  assert.equal(created.nextRunAt, T0 + 3_600_000);
  assert.equal(created.running, false);
  assert.equal(created.effort, "high");
  assert.equal(created.tier, "medium");
  assert.equal(created.workspace, WS);
  assert.equal(readEntries(dir).length, 1);
  assert.equal(store.list()[0].id, created.id);
});

test("create trims the prompt and normalises the cadence", async () => {
  const store = createStore(tempDir());
  const created = await store.create(input({ prompt: "  hello  \n", cadence: " 5m " }), T0);
  assert.equal(created.prompt, "hello");
  assert.equal(created.cadence, "5m");
});

test("create rejects an empty prompt", async () => {
  const dir = tempDir();
  await failsWith(() => createStore(dir).create(input({ prompt: "  \n " }), T0), /Missing the prompt/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("create rejects a prompt starting with /", async () => {
  const dir = tempDir();
  for (const prompt of ["/tabs new", "/schedule 5m x", "/Users/me/file.txt", "  /help"]) {
    await failsWith(() => createStore(dir).create(input({ prompt }), T0), /cannot start with \//);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("create rejects --auto-destroy together with --reuse-tab", async () => {
  const dir = tempDir();
  await failsWith(() => createStore(dir).create(input({ autoDestroy: true, reuseTab: true }), T0), /mutually exclusive/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal((await createStore(dir).create(input({ autoDestroy: true }), T0)).autoDestroy, true);
  assert.equal((await createStore(dir).create(input({ reuseTab: true }), T0)).reuseTab, true);
});

test("create with an invalid cadence writes nothing", async () => {
  const dir = tempDir();
  await failsWith(() => createStore(dir).create(input({ cadence: "0 0 31 2 *" }), T0), /never fires/);
  await failsWith(() => createStore(dir).create(input({ cadence: "nope" }), T0), /Invalid cadence/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("a created one-off has the absolute date as cadence and next run", async () => {
  const store = createStore(tempDir());
  const created = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  assert.equal(created.cadence, "2026-12-24 15:00");
  assert.equal(created.nextRunAt, new Date(2026, 11, 24, 15, 0).getTime());
});

test("pause clears the next run and a second pause is an error", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input(), T0);
  const paused = await store.pause(id);
  assert.equal(paused.status, "paused");
  assert.equal(paused.nextRunAt, null);
  await failsWith(() => store.pause(id), /already paused/);
});

test("pause on a done schedule is an error", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ status: "done", nextRunAt: null })]);
  await failsWith(() => createStore(dir).pause("aaaa"), /already done/);
});

test("resume of a recurring one keeps the anchor and computes the slot after now", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "1h" }), T0);
  await store.pause(id);
  const later = T0 + 5 * 3_600_000 + 1_000;
  const resumed = await store.resume(id, later);
  assert.equal(resumed.status, "active");
  assert.equal(resumed.anchorAt, T0);
  assert.equal(resumed.nextRunAt, T0 + 6 * 3_600_000);
});

test("resume of an active or done schedule is an error", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ id: "aaaaaaaa" }), entry({ id: "bbbbbbbb", status: "done", nextRunAt: null })]);
  const store = createStore(dir);
  await failsWith(() => store.resume("aaaa"), /already active/);
  await failsWith(() => store.resume("bbbb"), /done.*edit/);
});

test("resume of a past one-off is rejected and points to edit", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  await store.pause(id);
  await failsWith(() => store.resume(id, new Date(2027, 0, 1).getTime()), /already passed.*edit/);
  assert.equal(store.list()[0].status, "paused");
});

test("resume of a still-future one-off reactivates it at its date", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  await store.pause(id);
  const resumed = await store.resume(id, T0);
  assert.equal(resumed.nextRunAt, new Date(2026, 11, 24, 15, 0).getTime());
});

test("edit changes the cadence and restarts from now", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "1h" }), T0);
  const edited = await store.edit(id, "5m", T0 + 10_000);
  assert.equal(edited.cadence, "5m");
  assert.equal(edited.anchorAt, T0 + 10_000);
  assert.equal(edited.nextRunAt, T0 + 10_000 + 300_000);
});

test("edit of a done one-off reactivates it", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ cadence: "2026-01-01 10:00", status: "done", nextRunAt: null })]);
  const edited = await createStore(dir).edit("aaaa", "2026-12-24 15:00", T0);
  assert.equal(edited.status, "active");
  assert.equal(edited.nextRunAt, new Date(2026, 11, 24, 15, 0).getTime());
});

test("edit of a paused schedule leaves it paused with no next run", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input(), T0);
  await store.pause(id);
  const edited = await store.edit(id, "2h", T0 + 1000);
  assert.equal(edited.status, "paused");
  assert.equal(edited.nextRunAt, null);
  assert.equal(edited.cadence, "2h");
});

test("edit with an invalid cadence leaves the schedule as it was", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input(), T0);
  const before = fs.readFileSync(path.join(dir, "schedules.json"), "utf-8");
  await failsWith(() => store.edit(id, "nope", T0), /Invalid cadence/);
  assert.equal(fs.readFileSync(path.join(dir, "schedules.json"), "utf-8"), before);
});

test("remove deletes the schedule and a second remove says not found", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input(), T0);
  assert.equal(await store.remove(id), id);
  assert.deepEqual(store.list(), []);
  await failsWith(() => store.remove(id), /not found/);
});

test("a unique id prefix is enough, an ambiguous or missing one is not", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ id: "ab111111" }), entry({ id: "ab222222" }), entry({ id: "cd333333" })]);
  const store = createStore(dir);
  await failsWith(() => store.pause("ab"), /Ambiguous/);
  await failsWith(() => store.pause("zz"), /not found/);
  await failsWith(() => store.pause(""), /not found/);
  assert.equal((await store.pause("ab2")).id, "ab222222");
  assert.equal((await store.pause("c")).id, "cd333333");
});

test("a corrupted file stays byte-for-byte identical and blocks every write", async () => {
  const dir = tempDir();
  const file = path.join(dir, "schedules.json");
  const garbage = Buffer.from('[{"id": "a", truncated');
  fs.writeFileSync(file, garbage);
  const store = createStore(dir);
  assert.throws(() => store.list(), /unreadable/);
  await failsWith(() => store.create(input(), T0), /unreadable/);
  await failsWith(() => store.pause("a"), /unreadable/);
  await failsWith(() => store.remove("a"), /unreadable/);
  await failsWith(() => store.claimDue(WS, never, T0), /unreadable/);
  assert.deepEqual(fs.readFileSync(file), garbage);
  assert.equal(fs.existsSync(path.join(dir, "schedules.lock")), false);
});

test("valid JSON that is not an array is treated as corrupted", async () => {
  const dir = tempDir();
  const file = path.join(dir, "schedules.json");
  fs.writeFileSync(file, '{"a":1}');
  await failsWith(() => createStore(dir).create(input(), T0), /unreadable/);
  assert.equal(fs.readFileSync(file, "utf-8"), '{"a":1}');
});

test("a lock older than 10 seconds is taken over", async () => {
  const dir = tempDir();
  const lock = path.join(dir, "schedules.lock");
  fs.writeFileSync(lock, "morto");
  const old = new Date(Date.now() - 20_000);
  fs.utimesSync(lock, old, old);
  await createStore(dir).create(input(), T0);
  assert.equal(readEntries(dir).length, 1);
  assert.equal(fs.existsSync(lock), false);
});

test("a recent lock held by others fails the write with a readable error", async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "schedules.lock"), "altro");
  await failsWith(() => createStore(dir).create(input(), T0), /locked by another instance/);
  assert.equal(fs.readFileSync(path.join(dir, "schedules.lock"), "utf-8"), "altro");
  assert.equal(fs.existsSync(path.join(dir, "schedules.json")), false);
});

test("claimDue starts a due schedule and advances the next run", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input({ cadence: "1h" }), T0);
  const now = T0 + 3_600_000 + 5_000;
  const claimed = await store.claimDue(WS, never, now);
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].id, id);
  assert.deepEqual(claimed[0].run, { n: 1, pid: process.pid, startedAt: now });
  const saved = store.list()[0];
  assert.equal(saved.nextRunAt, T0 + 2 * 3_600_000);
  assert.equal(saved.running, true);
  assert.equal(saved.runs, 1);
});

test("claimDue before time does nothing and writes nothing", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  await store.create(input(), T0);
  const before = fs.readFileSync(path.join(dir, "schedules.json"), "utf-8");
  assert.deepEqual(await store.claimDue(WS, never, T0 + 3_599_000), []);
  assert.equal(fs.readFileSync(path.join(dir, "schedules.json"), "utf-8"), before);
});

test("claimDue never takes schedules from another folder", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  await store.create(input({ workspace: "/work/b" }), T0);
  const before = fs.readFileSync(path.join(dir, "schedules.json"), "utf-8");
  assert.deepEqual(await store.claimDue(WS, never, T0 + 10 * 3_600_000), []);
  assert.equal(fs.readFileSync(path.join(dir, "schedules.json"), "utf-8"), before);
});

test("claimDue takes only its own folder's when both coexist", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ id: "aaaaaaaa", nextRunAt: T0 }), entry({ id: "bbbbbbbb", workspace: "/work/b", nextRunAt: T0 })]);
  const claimed = await createStore(dir).claimDue(WS, never, T0);
  assert.deepEqual(claimed.map((s) => s.id), ["aaaaaaaa"]);
  assert.equal(readEntries(dir).find((s) => s.id === "bbbbbbbb")!.nextRunAt, T0);
});

test("claimDue ignores paused schedules", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input(), T0);
  await store.pause(id);
  assert.deepEqual(await store.claimDue(WS, never, T0 + 10 * 3_600_000), []);
});

test("a recurring one more than 60 seconds late does not start and advances", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  await store.create(input({ cadence: "1h" }), T0);
  const due = T0 + 3_600_000;
  assert.deepEqual(await store.claimDue(WS, never, due + 60_001), []);
  const saved = store.list()[0];
  assert.equal(saved.nextRunAt, T0 + 2 * 3_600_000);
  assert.equal(saved.runs, 0);
  assert.equal(saved.run, undefined);
});

test("a recurring one exactly 60 seconds late starts", async () => {
  const store = createStore(tempDir());
  await store.create(input({ cadence: "1h" }), T0);
  assert.equal((await store.claimDue(WS, never, T0 + 3_600_000 + 60_000)).length, 1);
});

test("a one-off days late still starts and ends up done", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  const week = new Date(2026, 11, 31, 15).getTime();
  const claimed = await store.claimDue(WS, never, week);
  assert.deepEqual(claimed.map((s) => s.id), [id]);
  const saved = store.list()[0];
  assert.equal(saved.status, "done");
  assert.equal(saved.nextRunAt, null);
});

test("a recurring one with a busy tab advances without starting", async () => {
  const store = createStore(tempDir());
  await store.create(input({ cadence: "1h" }), T0);
  const now = T0 + 3_600_000;
  assert.deepEqual(await store.claimDue(WS, () => true, now), []);
  const saved = store.list()[0];
  assert.equal(saved.nextRunAt, T0 + 2 * 3_600_000);
  assert.equal(saved.runs, 0);
});

test("a one-off with a busy tab waits, and starts when it frees up", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  const due = new Date(2026, 11, 24, 15).getTime();
  const before = fs.readFileSync(path.join(dir, "schedules.json"), "utf-8");
  assert.deepEqual(await store.claimDue(WS, () => true, due), []);
  assert.equal(fs.readFileSync(path.join(dir, "schedules.json"), "utf-8"), before);
  assert.equal(store.list()[0].status, "active");
  assert.equal((await store.claimDue(WS, never, due + 1000)).length, 1);
  assert.equal(store.list()[0].status, "done");
});

test("a recurring one with the previous run still alive advances without restarting", async () => {
  const store = createStore(tempDir());
  await store.create(input({ cadence: "1h" }), T0);
  const first = await store.claimDue(WS, never, T0 + 3_600_000);
  assert.equal(first.length, 1);
  assert.deepEqual(await store.claimDue(WS, never, T0 + 2 * 3_600_000), []);
  const saved = store.list()[0];
  assert.equal(saved.nextRunAt, T0 + 3 * 3_600_000);
  assert.equal(saved.runs, 1);
  assert.equal(saved.run!.n, 1);
});

test("a one-off with the previous run alive keeps waiting", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input({ cadence: "1h" }), T0);
  await store.claimDue(WS, never, T0 + 3_600_000);
  const edited = await store.edit(id, "2026-12-24 15:00", T0 + 3_600_000);
  const due = edited.nextRunAt!;
  assert.deepEqual(await store.claimDue(WS, never, due), []);
  assert.equal(store.list()[0].status, "active");
  await store.finish(id, 1, { outcome: "ok", text: "fatto" }, due);
  assert.equal((await store.claimDue(WS, never, due + 1000)).length, 1);
});

test("a run of another live process blocks, one of a dead process does not", async () => {
  const alive = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
  try {
    const dead = await deadPid();
    const dir = tempDir();
    writeEntries(dir, [
      entry({ id: "aaaaaaaa", nextRunAt: T0, run: { n: 1, pid: alive.pid!, startedAt: T0 - 1000 }, runs: 1 }),
      entry({ id: "bbbbbbbb", nextRunAt: T0, run: { n: 1, pid: dead, startedAt: T0 - 1000 }, runs: 1 }),
    ]);
    const store = createStore(dir);
    assert.equal(store.list().find((s) => s.id === "aaaaaaaa")!.running, true);
    assert.equal(store.list().find((s) => s.id === "bbbbbbbb")!.running, false);
    const claimed = await store.claimDue(WS, never, T0);
    assert.deepEqual(claimed.map((s) => s.id), ["bbbbbbbb"]);
    assert.equal(claimed[0].run!.n, 2);
  } finally {
    alive.kill();
  }
});

test("the run number is stable and grows by one at each start", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  const numbers: number[] = [];
  for (let k = 1; k <= 3; k++) {
    const [claimed] = await store.claimDue(WS, never, T0 + k * 1000);
    numbers.push(claimed.run!.n);
    await store.finish(id, claimed.run!.n, { outcome: "ok", text: `r${k}` }, T0 + k * 1000 + 10);
  }
  assert.deepEqual(numbers, [1, 2, 3]);
  assert.deepEqual(store.history(id).runs.map((r) => r.n), [3, 2, 1]);
});

test("finish writes the run, the last run and frees the slot", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  await store.claimDue(WS, never, T0 + 1000);
  await store.attachSession(id, 1, "sess-1");
  await store.finish(id, 1, { outcome: "limit", text: "final answer", session: "sess-1" }, T0 + 4000);
  const saved = store.list()[0];
  assert.equal(saved.run, undefined);
  assert.equal(saved.running, false);
  assert.deepEqual(saved.lastRun, { n: 1, at: T0 + 1000, outcome: "limit" });
  assert.deepEqual(store.history(id).runs, [
    { n: 1, startedAt: T0 + 1000, endedAt: T0 + 4000, outcome: "limit", session: "sess-1", text: "final answer" },
  ]);
});

test("the history keeps only the last 100 runs, newest first", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  const total = MAX_RUNS + 5;
  for (let k = 1; k <= total; k++) {
    await store.claimDue(WS, never, T0 + k * 1000);
    await store.finish(id, k, { outcome: "ok", text: `r${k}` }, T0 + k * 1000 + 1);
  }
  const { runs } = store.history(id);
  assert.equal(runs.length, 100);
  assert.equal(runs[0].n, total);
  assert.equal(runs[0].text, `r${total}`);
  assert.equal(runs.at(-1)!.n, total - 99);
  const lines = fs.readFileSync(path.join(dir, "schedule-runs", `${id}.jsonl`), "utf-8").trim().split("\n");
  assert.equal(lines.length, 100);
});

test("a history with a run in progress shows it on top as running", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  await store.claimDue(WS, never, T0 + 1000);
  const { runs, schedule } = store.history(id);
  assert.equal(schedule.running, true);
  assert.equal(runs[0].outcome, "running");
  assert.equal(runs[0].n, 1);
});

test("a run whose process died shows as stopped", async () => {
  const dir = tempDir();
  const dead = await deadPid();
  writeEntries(dir, [entry({ run: { n: 4, pid: dead, startedAt: T0, session: "s" }, runs: 4 })]);
  const { runs, schedule } = createStore(dir).history("aaaa");
  assert.equal(schedule.running, false);
  assert.deepEqual(runs.map((r) => [r.n, r.outcome, r.session]), [[4, "stopped", "s"]]);
});

test("a new start records the half-done run as stopped", async () => {
  const dir = tempDir();
  const dead = await deadPid();
  writeEntries(dir, [entry({ nextRunAt: T0, run: { n: 1, pid: dead, startedAt: T0 - 5000 }, runs: 1 })]);
  const store = createStore(dir);
  await store.claimDue(WS, never, T0);
  const runs = store.history("aaaa").runs;
  assert.deepEqual(runs.map((r) => [r.n, r.outcome]), [[2, "running"], [1, "stopped"]]);
});

test("remove also deletes the history but not others", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const a = await store.create(input({ cadence: "1s" }), T0);
  const b = await store.create(input({ cadence: "1s" }), T0);
  await store.claimDue(WS, never, T0 + 1000);
  await store.finish(a.id, 1, { outcome: "ok", text: "x" }, T0 + 1100);
  await store.finish(b.id, 1, { outcome: "ok", text: "y" }, T0 + 1100);
  await store.remove(a.id);
  assert.equal(fs.existsSync(path.join(dir, "schedule-runs", `${a.id}.jsonl`)), false);
  assert.equal(fs.existsSync(path.join(dir, "schedule-runs", `${b.id}.jsonl`)), true);
  assert.throws(() => store.history(a.id), /not found/);
});

test("finish on a deleted schedule recreates nothing", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  await store.claimDue(WS, never, T0 + 1000);
  await store.remove(id);
  await store.finish(id, 1, { outcome: "ok", text: "tardi", session: "s" }, T0 + 2000);
  assert.deepEqual(store.list(), []);
  assert.equal(fs.existsSync(path.join(dir, "schedule-runs", `${id}.jsonl`)), false);
});

test("finish with a number other than the running one changes nothing", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  await store.claimDue(WS, never, T0 + 1000);
  await store.finish(id, 7, { outcome: "ok", text: "x" }, T0 + 2000);
  assert.equal(store.list()[0].run!.n, 1);
  assert.equal(fs.existsSync(path.join(dir, "schedule-runs")), false);
});

test("a done schedule stays readable with its history", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  const due = new Date(2026, 11, 24, 15).getTime();
  await store.claimDue(WS, never, due);
  await store.finish(id, 1, { outcome: "ok", text: "ecco" }, due + 500);
  const { schedule, runs } = store.history(id);
  assert.equal(schedule.status, "done");
  assert.equal(runs[0].text, "ecco");
});

test("real processes creating in parallel lose no entries", async () => {
  const dir = tempDir();
  const script = `
    const { createStore } = await import(${JSON.stringify(STORE_URL)});
    const store = createStore(process.argv[1]);
    for (let k = 0; k < 5; k++) {
      await store.create({ prompt: "p" + process.argv[2] + "-" + k, cadence: "1h", autoDestroy: false, reuseTab: false, workspace: "/w", model: "m" });
    }
  `;
  const results = await Promise.all(Array.from({ length: 6 }, (_, k) => runChild(script, dir, String(k))));
  for (const r of results) assert.equal(r.code, 0, r.err);
  const entries = readEntries(dir);
  assert.equal(entries.length, 30);
  assert.equal(new Set(entries.map((e) => e.prompt)).size, 30);
  assert.equal(new Set(entries.map((e) => e.id)).size, 30);
});

test("real processes claiming the same due run give it to a single winner", async () => {
  const dir = tempDir();
  const { id } = await createStore(dir).create(input({ workspace: "/w", cadence: "1h" }), T0);
  const script = `
    const { createStore } = await import(${JSON.stringify(STORE_URL)});
    const claimed = await createStore(process.argv[1]).claimDue("/w", () => false, ${T0 + 3_600_000});
    process.stdout.write(String(claimed.length));
  `;
  const results = await Promise.all(Array.from({ length: 6 }, () => runChild(script, dir)));
  for (const r of results) assert.equal(r.code, 0, r.err);
  const winners = results.filter((r) => r.out === "1");
  assert.equal(winners.length, 1);
  assert.equal(results.filter((r) => r.out === "0").length, 5);
  const saved = readEntries(dir).find((s) => s.id === id)!;
  assert.equal(saved.runs, 1);
});

test("real processes claiming the same one-off give it to a single winner", async () => {
  const dir = tempDir();
  await createStore(dir).create(input({ workspace: "/w", cadence: "2026-12-24 15:00" }), T0);
  const due = new Date(2026, 11, 24, 15).getTime();
  const script = `
    const { createStore } = await import(${JSON.stringify(STORE_URL)});
    const claimed = await createStore(process.argv[1]).claimDue("/w", () => false, ${due});
    process.stdout.write(String(claimed.length));
  `;
  const results = await Promise.all(Array.from({ length: 6 }, () => runChild(script, dir)));
  assert.deepEqual(results.map((r) => r.out).sort(), ["0", "0", "0", "0", "0", "1"]);
});

test("with --reuse-tab the schedule belongs to the live process holding the tab, as long as it renews it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-tab-"));
  const store = createStore(dir);
  const { id, nextRunAt } = await store.create(
    { prompt: "p", cadence: "5m", autoDestroy: false, reuseTab: true, workspace: "/w", model: "m" },
    Date.now() - 300_000
  );
  const tabFile = path.join(dir, "schedule-runs", `${id}.tab`);
  store.holdTab(id);
  fs.writeFileSync(tabFile, String(process.ppid));
  assert.equal((await store.claimDue("/w", () => false, nextRunAt! + 1000)).length, 0);
  assert.equal(store.list()[0].nextRunAt, nextRunAt);

  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(tabFile, old, old);
  assert.equal((await store.claimDue("/w", () => false, nextRunAt! + 1000)).length, 1);
});

test("an already saved result does not become stopped if MIKROBO exits before updating the schedule", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-crash-"));
  const file = path.join(dir, "schedules.json");
  const store = createStore(dir);
  const { id, nextRunAt } = await store.create({ prompt: "p", cadence: "5m", autoDestroy: false, reuseTab: false, workspace: "/w", model: "m" });
  await store.claimDue("/w", () => false, nextRunAt!);
  const beforeFinish = fs.readFileSync(file, "utf-8");
  await store.finish(id, 1, { outcome: "ok", text: "buono" });
  fs.writeFileSync(file, beforeFinish);

  const restarted = createStore(dir);
  assert.equal(restarted.list()[0].lastRun?.outcome, "ok");
  await restarted.claimDue("/w", () => false, nextRunAt! + 300_000);
  assert.deepEqual(restarted.history(id).runs.map((r) => [r.n, r.outcome, r.text]), [[2, "running", ""], [1, "ok", "buono"]]);
});
