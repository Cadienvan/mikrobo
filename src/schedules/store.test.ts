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
  prompt: "fai qualcosa",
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

test("senza file la lista è vuota e nulla viene scritto", () => {
  const dir = tempDir();
  assert.deepEqual(createStore(dir).list(), []);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("create salva l'entry con id esadecimale, origine e prima esecuzione dopo un intervallo", async () => {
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

test("create elimina gli spazi attorno al prompt e normalizza la cadenza", async () => {
  const store = createStore(tempDir());
  const created = await store.create(input({ prompt: "  ciao  \n", cadence: " 5m " }), T0);
  assert.equal(created.prompt, "ciao");
  assert.equal(created.cadence, "5m");
});

test("create rifiuta un prompt vuoto", async () => {
  const dir = tempDir();
  await failsWith(() => createStore(dir).create(input({ prompt: "  \n " }), T0), /Manca il prompt/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("create rifiuta un prompt che comincia con /", async () => {
  const dir = tempDir();
  for (const prompt of ["/tabs new", "/schedule 5m x", "/Users/me/file.txt", "  /help"]) {
    await failsWith(() => createStore(dir).create(input({ prompt }), T0), /non può iniziare con \//);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("create rifiuta --auto-destroy insieme a --reuse-tab", async () => {
  const dir = tempDir();
  await failsWith(() => createStore(dir).create(input({ autoDestroy: true, reuseTab: true }), T0), /si escludono/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal((await createStore(dir).create(input({ autoDestroy: true }), T0)).autoDestroy, true);
  assert.equal((await createStore(dir).create(input({ reuseTab: true }), T0)).reuseTab, true);
});

test("create con una cadenza non valida non scrive nulla", async () => {
  const dir = tempDir();
  await failsWith(() => createStore(dir).create(input({ cadence: "0 0 31 2 *" }), T0), /non scatta mai/);
  await failsWith(() => createStore(dir).create(input({ cadence: "boh" }), T0), /Cadenza non valida/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("un'una tantum creata ha la data assoluta come cadenza e prossima esecuzione", async () => {
  const store = createStore(tempDir());
  const created = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  assert.equal(created.cadence, "2026-12-24 15:00");
  assert.equal(created.nextRunAt, new Date(2026, 11, 24, 15, 0).getTime());
});

test("pause azzera la prossima esecuzione e una seconda pause è un errore", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input(), T0);
  const paused = await store.pause(id);
  assert.equal(paused.status, "paused");
  assert.equal(paused.nextRunAt, null);
  await failsWith(() => store.pause(id), /già sospeso/);
});

test("pause su uno schedule concluso è un errore", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ status: "done", nextRunAt: null })]);
  await failsWith(() => createStore(dir).pause("aaaa"), /già concluso/);
});

test("resume di un ricorrente tiene l'origine e calcola lo slot dopo ora", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "1h" }), T0);
  await store.pause(id);
  const later = T0 + 5 * 3_600_000 + 1_000;
  const resumed = await store.resume(id, later);
  assert.equal(resumed.status, "active");
  assert.equal(resumed.anchorAt, T0);
  assert.equal(resumed.nextRunAt, T0 + 6 * 3_600_000);
});

test("resume di uno schedule attivo o concluso è un errore", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ id: "aaaaaaaa" }), entry({ id: "bbbbbbbb", status: "done", nextRunAt: null })]);
  const store = createStore(dir);
  await failsWith(() => store.resume("aaaa"), /già attivo/);
  await failsWith(() => store.resume("bbbb"), /concluso.*edit/);
});

test("resume di un'una tantum passata è rifiutato e rimanda a edit", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  await store.pause(id);
  await failsWith(() => store.resume(id, new Date(2027, 0, 1).getTime()), /già passata.*edit/);
  assert.equal(store.list()[0].status, "paused");
});

test("resume di un'una tantum ancora futura la riattiva alla sua data", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  await store.pause(id);
  const resumed = await store.resume(id, T0);
  assert.equal(resumed.nextRunAt, new Date(2026, 11, 24, 15, 0).getTime());
});

test("edit cambia la cadenza e riparte da ora", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "1h" }), T0);
  const edited = await store.edit(id, "5m", T0 + 10_000);
  assert.equal(edited.cadence, "5m");
  assert.equal(edited.anchorAt, T0 + 10_000);
  assert.equal(edited.nextRunAt, T0 + 10_000 + 300_000);
});

test("edit di una una-tantum conclusa la riattiva", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ cadence: "2026-01-01 10:00", status: "done", nextRunAt: null })]);
  const edited = await createStore(dir).edit("aaaa", "2026-12-24 15:00", T0);
  assert.equal(edited.status, "active");
  assert.equal(edited.nextRunAt, new Date(2026, 11, 24, 15, 0).getTime());
});

test("edit di uno schedule sospeso lo lascia sospeso senza prossima esecuzione", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input(), T0);
  await store.pause(id);
  const edited = await store.edit(id, "2h", T0 + 1000);
  assert.equal(edited.status, "paused");
  assert.equal(edited.nextRunAt, null);
  assert.equal(edited.cadence, "2h");
});

test("edit con una cadenza non valida lascia lo schedule com'era", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input(), T0);
  const before = fs.readFileSync(path.join(dir, "schedules.json"), "utf-8");
  await failsWith(() => store.edit(id, "boh", T0), /Cadenza non valida/);
  assert.equal(fs.readFileSync(path.join(dir, "schedules.json"), "utf-8"), before);
});

test("remove toglie lo schedule e un secondo remove dice non trovato", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input(), T0);
  assert.equal(await store.remove(id), id);
  assert.deepEqual(store.list(), []);
  await failsWith(() => store.remove(id), /non trovato/);
});

test("un prefisso di id univoco basta, uno ambiguo o assente no", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ id: "ab111111" }), entry({ id: "ab222222" }), entry({ id: "cd333333" })]);
  const store = createStore(dir);
  await failsWith(() => store.pause("ab"), /ambiguo/);
  await failsWith(() => store.pause("zz"), /non trovato/);
  await failsWith(() => store.pause(""), /non trovato/);
  assert.equal((await store.pause("ab2")).id, "ab222222");
  assert.equal((await store.pause("c")).id, "cd333333");
});

test("un file corrotto resta identico byte per byte e blocca ogni scrittura", async () => {
  const dir = tempDir();
  const file = path.join(dir, "schedules.json");
  const garbage = Buffer.from('[{"id": "a", è troncato');
  fs.writeFileSync(file, garbage);
  const store = createStore(dir);
  assert.throws(() => store.list(), /non è leggibile/);
  await failsWith(() => store.create(input(), T0), /non è leggibile/);
  await failsWith(() => store.pause("a"), /non è leggibile/);
  await failsWith(() => store.remove("a"), /non è leggibile/);
  await failsWith(() => store.claimDue(WS, never, T0), /non è leggibile/);
  assert.deepEqual(fs.readFileSync(file), garbage);
  assert.equal(fs.existsSync(path.join(dir, "schedules.lock")), false);
});

test("un JSON valido ma non un elenco è trattato come corrotto", async () => {
  const dir = tempDir();
  const file = path.join(dir, "schedules.json");
  fs.writeFileSync(file, '{"a":1}');
  await failsWith(() => createStore(dir).create(input(), T0), /non è leggibile/);
  assert.equal(fs.readFileSync(file, "utf-8"), '{"a":1}');
});

test("un lock vecchio di oltre 10 secondi viene preso in carico", async () => {
  const dir = tempDir();
  const lock = path.join(dir, "schedules.lock");
  fs.writeFileSync(lock, "morto");
  const old = new Date(Date.now() - 20_000);
  fs.utimesSync(lock, old, old);
  await createStore(dir).create(input(), T0);
  assert.equal(readEntries(dir).length, 1);
  assert.equal(fs.existsSync(lock), false);
});

test("un lock recente tenuto da altri fa fallire la scrittura con un errore leggibile", async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, "schedules.lock"), "altro");
  await failsWith(() => createStore(dir).create(input(), T0), /occupato da un'altra istanza/);
  assert.equal(fs.readFileSync(path.join(dir, "schedules.lock"), "utf-8"), "altro");
  assert.equal(fs.existsSync(path.join(dir, "schedules.json")), false);
});

test("claimDue fa partire uno schedule scaduto e fa avanzare la prossima esecuzione", async () => {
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

test("claimDue prima del tempo non fa nulla e non scrive", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  await store.create(input(), T0);
  const before = fs.readFileSync(path.join(dir, "schedules.json"), "utf-8");
  assert.deepEqual(await store.claimDue(WS, never, T0 + 3_599_000), []);
  assert.equal(fs.readFileSync(path.join(dir, "schedules.json"), "utf-8"), before);
});

test("claimDue non prende mai gli schedule di un'altra cartella", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  await store.create(input({ workspace: "/work/b" }), T0);
  const before = fs.readFileSync(path.join(dir, "schedules.json"), "utf-8");
  assert.deepEqual(await store.claimDue(WS, never, T0 + 10 * 3_600_000), []);
  assert.equal(fs.readFileSync(path.join(dir, "schedules.json"), "utf-8"), before);
});

test("claimDue prende solo quelli della propria cartella quando i due convivono", async () => {
  const dir = tempDir();
  writeEntries(dir, [entry({ id: "aaaaaaaa", nextRunAt: T0 }), entry({ id: "bbbbbbbb", workspace: "/work/b", nextRunAt: T0 })]);
  const claimed = await createStore(dir).claimDue(WS, never, T0);
  assert.deepEqual(claimed.map((s) => s.id), ["aaaaaaaa"]);
  assert.equal(readEntries(dir).find((s) => s.id === "bbbbbbbb")!.nextRunAt, T0);
});

test("claimDue ignora gli schedule sospesi", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input(), T0);
  await store.pause(id);
  assert.deepEqual(await store.claimDue(WS, never, T0 + 10 * 3_600_000), []);
});

test("un ricorrente in ritardo di oltre 60 secondi non parte e avanza", async () => {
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

test("un ricorrente in ritardo di esattamente 60 secondi parte", async () => {
  const store = createStore(tempDir());
  await store.create(input({ cadence: "1h" }), T0);
  assert.equal((await store.claimDue(WS, never, T0 + 3_600_000 + 60_000)).length, 1);
});

test("un'una tantum in ritardo di giorni parte comunque e risulta conclusa", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  const week = new Date(2026, 11, 31, 15).getTime();
  const claimed = await store.claimDue(WS, never, week);
  assert.deepEqual(claimed.map((s) => s.id), [id]);
  const saved = store.list()[0];
  assert.equal(saved.status, "done");
  assert.equal(saved.nextRunAt, null);
});

test("un ricorrente con la tab occupata avanza senza partire", async () => {
  const store = createStore(tempDir());
  await store.create(input({ cadence: "1h" }), T0);
  const now = T0 + 3_600_000;
  assert.deepEqual(await store.claimDue(WS, () => true, now), []);
  const saved = store.list()[0];
  assert.equal(saved.nextRunAt, T0 + 2 * 3_600_000);
  assert.equal(saved.runs, 0);
});

test("un'una tantum con la tab occupata aspetta, e parte quando si libera", async () => {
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

test("un ricorrente con l'esecuzione precedente ancora viva avanza senza ripartire", async () => {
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

test("un'una tantum con l'esecuzione precedente viva resta in attesa", async () => {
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

test("un'esecuzione di un altro processo vivo blocca, una di un processo morto no", async () => {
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

test("il numero di esecuzione è stabile e cresce di uno a ogni partenza", async () => {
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

test("finish scrive l'esecuzione, la ultima esecuzione e libera lo slot", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  await store.claimDue(WS, never, T0 + 1000);
  await store.attachSession(id, 1, "sess-1");
  await store.finish(id, 1, { outcome: "limit", text: "risposta finale", session: "sess-1" }, T0 + 4000);
  const saved = store.list()[0];
  assert.equal(saved.run, undefined);
  assert.equal(saved.running, false);
  assert.deepEqual(saved.lastRun, { n: 1, at: T0 + 1000, outcome: "limit" });
  assert.deepEqual(store.history(id).runs, [
    { n: 1, startedAt: T0 + 1000, endedAt: T0 + 4000, outcome: "limit", session: "sess-1", text: "risposta finale" },
  ]);
});

test("la cronologia conserva solo le ultime 100 esecuzioni, dalla più recente", async () => {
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

test("una cronologia con l'esecuzione in corso la mostra in testa come in corso", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  await store.claimDue(WS, never, T0 + 1000);
  const { runs, schedule } = store.history(id);
  assert.equal(schedule.running, true);
  assert.equal(runs[0].outcome, "running");
  assert.equal(runs[0].n, 1);
});

test("un'esecuzione il cui processo è morto compare come interrotta", async () => {
  const dir = tempDir();
  const dead = await deadPid();
  writeEntries(dir, [entry({ run: { n: 4, pid: dead, startedAt: T0, session: "s" }, runs: 4 })]);
  const { runs, schedule } = createStore(dir).history("aaaa");
  assert.equal(schedule.running, false);
  assert.deepEqual(runs.map((r) => [r.n, r.outcome, r.session]), [[4, "stopped", "s"]]);
});

test("una nuova partenza registra come interrotta l'esecuzione rimasta a metà", async () => {
  const dir = tempDir();
  const dead = await deadPid();
  writeEntries(dir, [entry({ nextRunAt: T0, run: { n: 1, pid: dead, startedAt: T0 - 5000 }, runs: 1 })]);
  const store = createStore(dir);
  await store.claimDue(WS, never, T0);
  const runs = store.history("aaaa").runs;
  assert.deepEqual(runs.map((r) => [r.n, r.outcome]), [[2, "running"], [1, "stopped"]]);
});

test("remove cancella anche la cronologia ma non altre", async () => {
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
  assert.throws(() => store.history(a.id), /non trovato/);
});

test("finish su uno schedule eliminato non ricrea nulla", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  await store.claimDue(WS, never, T0 + 1000);
  await store.remove(id);
  await store.finish(id, 1, { outcome: "ok", text: "tardi", session: "s" }, T0 + 2000);
  assert.deepEqual(store.list(), []);
  assert.equal(fs.existsSync(path.join(dir, "schedule-runs", `${id}.jsonl`)), false);
});

test("finish con un numero che non è quello in corso non cambia nulla", async () => {
  const dir = tempDir();
  const store = createStore(dir);
  const { id } = await store.create(input({ cadence: "1s" }), T0);
  await store.claimDue(WS, never, T0 + 1000);
  await store.finish(id, 7, { outcome: "ok", text: "x" }, T0 + 2000);
  assert.equal(store.list()[0].run!.n, 1);
  assert.equal(fs.existsSync(path.join(dir, "schedule-runs")), false);
});

test("uno schedule concluso resta leggibile con la sua cronologia", async () => {
  const store = createStore(tempDir());
  const { id } = await store.create(input({ cadence: "2026-12-24 15:00" }), T0);
  const due = new Date(2026, 11, 24, 15).getTime();
  await store.claimDue(WS, never, due);
  await store.finish(id, 1, { outcome: "ok", text: "ecco" }, due + 500);
  const { schedule, runs } = store.history(id);
  assert.equal(schedule.status, "done");
  assert.equal(runs[0].text, "ecco");
});

test("processi veri che creano in parallelo non perdono nessuna entry", async () => {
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

test("processi veri che reclamano la stessa esecuzione scaduta ne danno una a un solo vincitore", async () => {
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

test("processi veri che reclamano la stessa una-tantum ne danno una a un solo vincitore", async () => {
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

test("con --reuse-tab lo schedule spetta al processo vivo che tiene la tab, finché la rinnova", async () => {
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

test("un risultato già salvato non diventa interrotto se MIKROBO si chiude prima di aggiornare lo schedule", async () => {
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
