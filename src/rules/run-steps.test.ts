import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import type { Message } from "ollama";
import { registerSubAgent } from "../agents/registry.js";
import { Conversation, runIn } from "../conversation.js";

// emit scrive nel file di sessione vero: in questo processo (un test = un processo) l'append diventa un no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

// Risposta finta di Ollama: una riga NDJSON con la risposta finale, e copia di ciò che il client ha inviato.
const sent: { messages: Message[] }[] = [];
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body)));
  const line = JSON.stringify({ model: "m", message: { role: "assistant", content: "fatto" }, done: true });
  return new Response(line + "\n", { status: 200 });
}) as typeof fetch;

// Il workspace si fissa all'import di paths.ts: si cambia cartella prima di caricare il resto.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-steps-")));
fs.writeFileSync(path.join(ws, "MIKROBO.md"), "REGOLA-UNO");
process.chdir(ws);
const { runSteps } = await import("../agents/run-steps.js");

const run = (messages: Message[], systemPrompt?: string) =>
  runIn(new Conversation("s-steps"), () =>
    runSteps({ context: { agentId: "main" }, messages, tools: {}, signal: new AbortController().signal, systemPrompt }),
  );

test("runSteps: il prompt inviato al modello contiene il prompt di base e le regole", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "system", content: "BASE" }, { role: "user", content: "ciao" }];
  const { finalText } = await run(messages, "BASE");
  assert.equal(finalText, "fatto");
  const system = sent[0].messages.filter((m) => m.role === "system");
  assert.equal(system.length, 1, "un solo messaggio di sistema");
  assert.ok(system[0].content.startsWith("BASE") && system[0].content.includes("REGOLA-UNO"));
  assert.equal(messages[0].content, system[0].content, "aggiornato sul posto");
});

test("runSteps: una modifica al file di regole vale dal passo successivo, senza riavvio", async () => {
  sent.length = 0;
  fs.writeFileSync(path.join(ws, "MIKROBO.md"), "REGOLA-DUE");
  const messages: Message[] = [{ role: "system", content: "BASE" }, { role: "user", content: "ciao" }];
  await run(messages, "BASE");
  assert.ok(sent[0].messages[0].content.includes("REGOLA-DUE") && !sent[0].messages[0].content.includes("REGOLA-UNO"));
});

test("runSteps: senza systemPrompt il primo messaggio non si tocca", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "system", content: "SOLO-BASE" }, { role: "user", content: "ciao" }];
  await run(messages);
  assert.equal(sent[0].messages[0].content, "SOLO-BASE");
});

test("runSteps: se il primo messaggio non è di sistema non lo sovrascrive", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "user", content: "ciao" }];
  await run(messages, "BASE");
  assert.equal(sent[0].messages[0].content, "ciao");
  assert.equal(sent[0].messages.filter((m) => m.role === "system").length, 0);
});

test("registerSubAgent: ogni sub-agent parte con il suo insieme di regole già viste, vuoto", () => {
  runIn(new Conversation("s-reg"), () => {
    const a = registerSubAgent({ prompt: "p", model: "m" });
    const b = registerSubAgent({ prompt: "p", model: "m" });
    assert.equal(a.rulesSeen.size, 0);
    assert.notEqual(a.rulesSeen, b.rulesSeen);
  });
});
