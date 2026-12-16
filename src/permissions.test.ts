import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { answerApproval } from "./approvals.js";
import { Conversation, runIn } from "./conversation.js";
import { authorize, type PermissionRequest } from "./permissions.js";

// requestApproval scrive un evento nel file di sessione vero: in questo processo l'append diventa un no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

const signal = new AbortController().signal;
// Omit distribuito sull'unione: Omit<Union> perderebbe i campi propri di ogni azione.
type Request = PermissionRequest extends infer R ? (R extends unknown ? Omit<R, "agentId" | "signal"> : never) : never;
const ask = (c: Conversation, request: Request) =>
  runIn(c, () => authorize({ agentId: "main", signal, ...request } as PermissionRequest));
async function reply(c: Conversation, how: "yes" | "no" | "always") {
  for (let i = 0; i < 200 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  const [pending] = c.pending;
  assert.ok(pending, "nessuna richiesta di approvazione");
  runIn(c, () => answerApproval(pending.id, how));
  return pending.request;
}

test('"sempre" per run_code vale per tutto run_code, nella stessa tab', async () => {
  const c = new Conversation("p1");
  const first = ask(c, { action: "run_code", runner: "node", target: "a.js", args: [] });
  await reply(c, "always");
  assert.deepEqual(await first, { allow: true });
  assert.deepEqual(await ask(c, { action: "run_code", runner: "node", target: "b.js", args: [] }), { allow: true });
  assert.equal(c.pending.length, 0);
  const other = new Conversation("p1b");
  const asked = ask(other, { action: "run_code", runner: "node", target: "a.js", args: [] });
  await reply(other, "yes");
  await asked;
});

test('"sempre" per web_fetch vale per dominio', async () => {
  const c = new Conversation("p2");
  const first = ask(c, { action: "web_fetch", url: "https://a.example/x", host: "a.example" });
  await reply(c, "always");
  await first;
  assert.deepEqual(await ask(c, { action: "web_fetch", url: "https://a.example/y", host: "a.example" }), { allow: true });
  const second = ask(c, { action: "web_fetch", url: "https://b.example/", host: "b.example" });
  assert.equal((await reply(c, "no")).title, "leggere una pagina di b.example");
  assert.deepEqual(await second, { allow: false, reason: "l'utente ha rifiutato" });
});

test("bash non offre \"sempre\"", async () => {
  const c = new Conversation("p3");
  const asked = ask(c, { action: "bash", command: "ls" });
  for (let i = 0; i < 200 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(c.pending[0].request.allowAlways, false);
  await reply(c, "yes");
  await asked;
});

test("mcp: il dettaglio è il JSON degli argomenti, tagliato se lungo", async () => {
  const c = new Conversation("p4");
  const asked = ask(c, { action: "mcp", server: "s", tool: "t", args: { testo: "x".repeat(5000) } });
  const request = await reply(c, "yes");
  await asked;
  assert.ok(request.detail!.startsWith('{\n  "testo": "xxx'));
  assert.ok(request.detail!.endsWith("\n[…]"));
  assert.ok(request.detail!.length < 1600);
  assert.equal(request.allowAlways, true);
});
