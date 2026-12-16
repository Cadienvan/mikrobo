import { test } from "node:test";
import assert from "node:assert/strict";
import { Conversation } from "../conversation.js";
import { runCommand, runEphemeral } from "./index.js";

const ctx = () => ({ conversation: new Conversation("s") });

// edit con una cadenza non valida fallisce prima di toccare il file degli schedule e riporta il testo ricevuto.
test("il resto del comando conserva a capo e doppi spazi", async () => {
  const result = await runEphemeral("/schedule edit abcd 5x  y\n\nz", ctx());
  assert.equal(result?.failed, true);
  assert.ok(result?.notice.includes("5x  y\n\nz"), result?.notice);
});

test("lo stesso resto arriva intatto passando da runCommand", async () => {
  const reply = await runCommand("/schedule edit abcd 5x  y\nz", ctx());
  assert.ok(reply?.includes("5x  y\nz"), reply ?? "");
  assert.ok(reply?.startsWith("Errore in /schedule:"));
});

test("schedule è effimero, anche scritto come / schedule", async () => {
  const plain = await runEphemeral("/schedule pause", ctx());
  assert.deepEqual(plain, { notice: "Usa `/schedule pause <id>`.", failed: true });
  const spaced = await runEphemeral("/ schedule pause", ctx());
  assert.deepEqual(spaced, plain);
});

test("un errore di un comando effimero è segnalato come fallito", async () => {
  const result = await runEphemeral("/schedule edit abcd", ctx());
  assert.deepEqual(result, { notice: "Usa `/schedule edit <id> <cadenza>`.", failed: true });
});

test("gli altri comandi non sono effimeri", async () => {
  const help = await runCommand("/help", ctx());
  const names = [...help!.matchAll(/^- `\/(\S+)/gm)].map((m) => m[1]);
  assert.ok(names.includes("schedule"));
  assert.ok(names.length > 3);
  for (const name of names.filter((n) => n !== "schedule")) {
    assert.equal(await runEphemeral(`/${name}`, ctx()), null, name);
  }
});

test("un comando sconosciuto o un testo normale non sono effimeri", async () => {
  assert.equal(await runEphemeral("/nonesiste", ctx()), null);
  assert.equal(await runEphemeral("ciao /schedule", ctx()), null);
  assert.equal(await runEphemeral("", ctx()), null);
  assert.equal(await runCommand("ciao", ctx()), null);
});

test("un comando sconosciuto dà il suggerimento di /help", async () => {
  assert.match((await runCommand("/nonesiste", ctx()))!, /Comando sconosciuto: \/nonesiste/);
});

test("help documenta m contro mo, le forme una tantum e le opzioni", async () => {
  const help = (await runCommand("/help", ctx()))!;
  assert.match(help, /`5m` \(minuti\)/);
  assert.match(help, /`2mo` \(mesi\)/);
  assert.match(help, /`15:00`, `2026-12-24 15:00`/);
  assert.match(help, /--auto-destroy/);
  assert.match(help, /--reuse-tab/);
});
