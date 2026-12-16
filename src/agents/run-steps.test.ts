import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import type { Message } from "ollama";
import { Conversation, runIn } from "../conversation.js";
import type { AgentTool } from "../tools/models.js";
import { runSteps } from "./run-steps.js";

// emit scrive nel file di sessione vero: in questo processo l'append diventa un no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

// Ollama finto: alla prima richiesta chiede il tool "primo", poi risponde con il testo finale. Copia ciò che il client invia.
type Sent = { tools?: { function: { name: string } }[] };
const sent: Sent[] = [];
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body)));
  const message =
    sent.length === 1
      ? { role: "assistant", content: "", tool_calls: [{ function: { name: "primo", arguments: { x: 1 } } }] }
      : { role: "assistant", content: "fatto" };
  return new Response(JSON.stringify({ model: "m", message, done: true }) + "\n", { status: 200 });
}) as typeof fetch;

const tool = (name: string, exec: AgentTool["exec"]): AgentTool => ({
  type: "function",
  function: { name, description: name, parameters: { type: "object", properties: {} } },
  exec,
});
const names = (s: Sent) => (s.tools ?? []).map((t) => t.function.name);
const run = (messages: Message[], tools: Parameters<typeof runSteps>[0]["tools"]) =>
  runIn(new Conversation("s-dyn"), () =>
    runSteps({ context: { agentId: "main" }, messages, tools, signal: new AbortController().signal }),
  );

test("un elenco di tool dato come funzione si rivaluta a ogni passo, e il tool eseguito viene da quel passo", async () => {
  sent.length = 0;
  const executed: string[] = [];
  let evaluations = 0;
  const messages: Message[] = [{ role: "user", content: "vai" }];
  const { finalText } = await run(messages, (): Record<string, AgentTool> => {
    evaluations++;
    return evaluations === 1
      ? { primo: tool("primo", async (args) => (executed.push(`primo:${JSON.stringify(args)}`), "ok-primo")) }
      : { secondo: tool("secondo", async () => "ok-secondo") };
  });
  assert.equal(finalText, "fatto");
  assert.equal(evaluations, 2, "una volta per passo");
  assert.deepEqual(names(sent[0]), ["primo"]);
  assert.deepEqual(names(sent[1]), ["secondo"], "il secondo passo vede l'elenco nuovo");
  assert.deepEqual(executed, ['primo:{"x":1}']);
  assert.equal(messages.find((m) => m.role === "tool")?.content, "ok-primo");
});

test("un tool che non è nell'elenco di quel passo è sconosciuto", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "user", content: "vai" }];
  await run(messages, () => ({ altro: tool("altro", async () => "x") }));
  assert.match(messages.find((m) => m.role === "tool")!.content, /ERRORE nell'esecuzione di primo: Tool sconosciuto: primo/);
});

test("un elenco fisso funziona come prima", async () => {
  sent.length = 0;
  const messages: Message[] = [{ role: "user", content: "vai" }];
  await run(messages, { primo: tool("primo", async () => "fisso") });
  assert.deepEqual(names(sent[0]), ["primo"]);
  assert.deepEqual(names(sent[1]), ["primo"]);
  assert.equal(messages.find((m) => m.role === "tool")?.content, "fisso");
});
