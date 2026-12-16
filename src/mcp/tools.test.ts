import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { answerApproval } from "../approvals.js";
import { Conversation, runIn } from "../conversation.js";
import type { McpCallResult, McpToolInfo } from "./client.js";
import type { McpServerDef } from "./config.js";
import {
  MAX_DESCRIPTION_CHARS,
  MAX_RESULT_CHARS,
  MAX_TOOL_NAME,
  TRUNCATED_RESULT,
  UNTRUSTED_NOTE,
  buildMcpTools,
  disableServer,
  enableServer,
  refreshEnabled,
  resultToText,
  toolName,
  type McpApi,
} from "./tools.js";

// requestApproval scrive un evento nel file di sessione vero: in questo processo l'append diventa un no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

const schema = (properties: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ type: "object", properties, ...extra });
const info = (name: string, over: Partial<McpToolInfo> = {}): McpToolInfo => ({ name, description: `descrizione di ${name}`, inputSchema: schema(), ...over });
const text = (t: string, isError = false): McpCallResult => ({ content: [{ type: "text", text: t }], isError });

type Call = { server: string; tool: string; args: Record<string, unknown>; signal?: AbortSignal };
function fakeApi(over: { servers?: string[]; tools?: Record<string, McpToolInfo[]>; result?: McpCallResult | Error } = {}) {
  const calls: Call[] = [];
  const state = { servers: over.servers ?? ["srv"], tools: over.tools ?? { srv: [info("echo")] } };
  const api: McpApi = {
    scan: () => ({ servers: state.servers.map((name) => ({ name, source: "progetto", command: "x", args: [], env: {} }) as McpServerDef), problems: [] }),
    tools: async (name) => {
      if (!state.tools[name]) throw new Error(`Server MCP "${name}" non avviato: prova`);
      return state.tools[name];
    },
    call: async (server, tool, args, signal) => {
      calls.push({ server, tool, args, signal });
      if (over.result instanceof Error) throw over.result;
      return over.result ?? text(`risposta di ${tool}`);
    },
  };
  return { api, calls, state };
}

// Risponde alla prossima richiesta di approvazione della conversazione.
async function answer(conversation: Conversation, how: "yes" | "no" | "always"): Promise<{ title: string; detail?: string }> {
  for (let i = 0; i < 200 && !conversation.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  const [pending] = conversation.pending;
  assert.ok(pending, "nessuna richiesta di approvazione");
  runIn(conversation, () => answerApproval(pending.id, how));
  return pending.request;
}
const ctx = (agentId = "main") => ({ agentId, signal: new AbortController().signal });
const exec = (conversation: Conversation, tool: { exec: Function }, args: Record<string, unknown>, c = ctx()) =>
  runIn(conversation, () => tool.exec(args, c) as Promise<string>);

test("toolName: prefisso, caratteri ripuliti, vuoto", () => {
  assert.equal(toolName("srv", "echo", new Set()), "mcp__srv__echo");
  assert.equal(toolName("srv", "leggi file.txt/x", new Set()), "mcp__srv__leggi_file_txt_x");
  assert.equal(toolName("srv", "già-pronto_ok", new Set()), "mcp__srv__gi_-pronto_ok");
  assert.equal(toolName("srv", "", new Set()), "mcp__srv__tool");
});

test("toolName: le collisioni si risolvono in modo deterministico", () => {
  const taken = new Set<string>();
  const names = ["a b", "a_b", "a.b"].map((t) => {
    const n = toolName("srv", t, taken);
    taken.add(n);
    return n;
  });
  assert.deepEqual(names, ["mcp__srv__a_b", "mcp__srv__a_b_2", "mcp__srv__a_b_3"]);
});

test("toolName: oltre 64 caratteri si taglia con un hash stabile e distinto", () => {
  const long = "x".repeat(80);
  const a = toolName("srv", long + "A", new Set());
  const b = toolName("srv", long + "B", new Set());
  assert.ok(a.length <= MAX_TOOL_NAME && b.length <= MAX_TOOL_NAME);
  assert.notEqual(a, b, "nomi lunghi con lo stesso inizio restano distinti");
  assert.equal(toolName("srv", long + "A", new Set()), a, "stabile");
  const taken = new Set([a]);
  const again = toolName("srv", long + "A", taken);
  assert.notEqual(again, a);
  assert.ok(again.length <= MAX_TOOL_NAME);
});

test("resultToText: testo, più parti, risorse con testo, contenuti non testuali omessi", () => {
  assert.equal(resultToText(text("ciao")), "ciao");
  assert.equal(
    resultToText({ content: [{ type: "text", text: "uno" }, { type: "image", data: "xxx" }, { type: "resource", resource: { uri: "u", text: "dentro" } }, { type: "resource", resource: { uri: "u", blob: "b" } }, { type: "audio" }, "boh", null], isError: false }),
    "uno\n[contenuto image omesso]\ndentro\n[contenuto resource omesso]\n[contenuto audio omesso]\n[contenuto sconosciuto omesso]\n[contenuto sconosciuto omesso]",
  );
});

test("resultToText: vuoto, troncato, e un errore del tool diventa un'eccezione", () => {
  assert.equal(resultToText({ content: [], isError: false }), "(nessun contenuto)");
  assert.throws(() => resultToText({ content: [], isError: true }), /il tool ha restituito un errore/);
  assert.throws(() => resultToText(text("fallito", true)), /^Error: fallito$/);
  const long = resultToText(text("a".repeat(MAX_RESULT_CHARS + 10)));
  assert.equal(long, "a".repeat(MAX_RESULT_CHARS) + `\n${TRUNCATED_RESULT}`);
});

test("buildMcpTools: solo i server attivati, ordinati, con nome, descrizione e schema", () => {
  const { api } = fakeApi();
  const enabled = new Map<string, McpToolInfo[]>([
    ["zeta", [info("b"), info("a", { inputSchema: schema({ text: { type: "string" } }, { required: ["text"] }) })]],
    ["alfa", [info("x")]],
  ]);
  const tools = buildMcpTools(enabled, api);
  assert.deepEqual(Object.keys(tools), ["mcp__alfa__x", "mcp__zeta__a", "mcp__zeta__b"]);
  const a = tools["mcp__zeta__a"].function;
  assert.equal(a.name, "mcp__zeta__a");
  assert.equal(a.description, `[MCP · zeta] descrizione di a ${UNTRUSTED_NOTE}`);
  assert.deepEqual(a.parameters, schema({ text: { type: "string" } }, { required: ["text"] }));
  assert.deepEqual(buildMcpTools(new Map(), api), {}, "nessun server attivo, nessun tool");
});

test("buildMcpTools: descrizione lunga tagliata ma la nota resta; schema anomalo sostituito da uno vuoto", () => {
  const { api } = fakeApi();
  const tools = buildMcpTools(new Map([["s", [info("a", { description: "d ".repeat(1000) }), info("b", { inputSchema: { type: "string" } }), info("c", { description: "", inputSchema: { type: "object" } })]]]), api);
  const a = tools["mcp__s__a"].function.description!;
  assert.ok(a.endsWith(UNTRUSTED_NOTE) && a.length < MAX_DESCRIPTION_CHARS + 120);
  assert.deepEqual(tools["mcp__s__b"].function.parameters, { type: "object", properties: {} });
  assert.deepEqual(tools["mcp__s__c"].function.parameters, { type: "object", properties: {} });
  assert.equal(tools["mcp__s__c"].function.description, `[MCP · s] ${UNTRUSTED_NOTE}`);
});

test("buildMcpTools: lo stesso nome su due server resta distinto; due nomi che si ripuliscono uguali anche", () => {
  const { api } = fakeApi();
  const tools = buildMcpTools(new Map([["a", [info("x")]], ["b", [info("x"), info("y z"), info("y_z")]]]), api);
  assert.deepEqual(Object.keys(tools), ["mcp__a__x", "mcp__b__x", "mcp__b__y_z", "mcp__b__y_z_2"]);
});

test("chiamata: chiede l'approvazione con titolo e argomenti, poi chiama il server con gli stessi argomenti", async () => {
  const { api, calls } = fakeApi({ result: text("fatto") });
  const c = new Conversation("s1");
  const tool = buildMcpTools(new Map([["srv", [info("echo")]]]), api)["mcp__srv__echo"];
  const pending = exec(c, tool, { text: "ciao", n: 2 });
  const request = await answer(c, "yes");
  assert.equal(request.title, "chiamare il tool MCP srv: echo");
  assert.equal(request.detail, JSON.stringify({ text: "ciao", n: 2 }, null, 2));
  assert.equal(await pending, "fatto");
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].server, calls[0].tool, calls[0].args], ["srv", "echo", { text: "ciao", n: 2 }]);
});

test("un rifiuto non raggiunge il server e restituisce un diniego esplicito", async () => {
  const { api, calls } = fakeApi();
  const c = new Conversation("s2");
  const tool = buildMcpTools(new Map([["srv", [info("echo")]]]), api)["mcp__srv__echo"];
  const pending = exec(c, tool, {});
  await answer(c, "no");
  assert.match(await pending, /^DENY: l'utente ha rifiutato\. Operazione negata, non riprovare\.$/);
  assert.equal(calls.length, 0);
});

test('"sempre" vale per quel tool di quel server, in quella tab, e non per gli altri', async () => {
  const { api, calls } = fakeApi();
  const c = new Conversation("s3");
  const tools = buildMcpTools(new Map([["srv", [info("echo"), info("altro")]], ["srv2", [info("echo")]]]), api);
  const first = exec(c, tools["mcp__srv__echo"], {});
  await answer(c, "always");
  await first;
  assert.equal(await exec(c, tools["mcp__srv__echo"], {}), "risposta di echo", "la seconda chiamata non chiede nulla");
  assert.equal(c.pending.length, 0);

  const other = exec(c, tools["mcp__srv__altro"], {});
  assert.equal((await answer(c, "yes")).title, "chiamare il tool MCP srv: altro", "un altro tool chiede");
  await other;
  const otherServer = exec(c, tools["mcp__srv2__echo"], {});
  assert.equal((await answer(c, "yes")).title, "chiamare il tool MCP srv2: echo", "lo stesso tool di un altro server chiede");
  await otherServer;

  const c2 = new Conversation("s3b");
  const elsewhere = exec(c2, tools["mcp__srv__echo"], {});
  await answer(c2, "yes");
  await elsewhere;
  assert.equal(calls.length, 5);
});

test("annullare mentre si attende l'approvazione interrompe senza chiamare il server", async () => {
  const { api, calls } = fakeApi();
  const c = new Conversation("s4");
  const tool = buildMcpTools(new Map([["srv", [info("echo")]]]), api)["mcp__srv__echo"];
  const controller = new AbortController();
  const pending = runIn(c, () => tool.exec({}, { agentId: "main", signal: controller.signal }));
  const failed = assert.rejects(pending);
  for (let i = 0; i < 100 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  controller.abort();
  runIn(c, () => answerApproval(c.pending[0].id, "no"));
  await failed;
  assert.equal(calls.length, 0);
});

test("la richiesta porta l'id dell'agente che chiama", async () => {
  const { api } = fakeApi();
  const c = new Conversation("s5");
  const tool = buildMcpTools(new Map([["srv", [info("echo")]]]), api)["mcp__srv__echo"];
  const pending = exec(c, tool, {}, ctx("agent-xyz"));
  for (let i = 0; i < 100 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(c.pending[0].request.agentId, "agent-xyz");
  await answer(c, "yes");
  await pending;
});

test("un errore del tool o del server arriva come eccezione, dopo l'approvazione", async () => {
  const c = new Conversation("s6");
  const failing = buildMcpTools(new Map([["srv", [info("echo")]]]), fakeApi({ result: text("fallito", true) }).api)["mcp__srv__echo"];
  const a = exec(c, failing, {});
  await answer(c, "yes");
  await assert.rejects(a, /^Error: fallito$/);

  const broken = buildMcpTools(new Map([["srv", [info("echo")]]]), fakeApi({ result: new Error('Il server "srv" non ha risposto entro 60 s') }).api)["mcp__srv__echo"];
  const b = exec(c, broken, {});
  await answer(c, "yes");
  await assert.rejects(b, /non ha risposto entro 60 s/);
});

test("enableServer: lista i tool del server e li ricorda per la tab; uno sconosciuto o rotto non attiva nulla", async () => {
  const { api } = fakeApi({ tools: { srv: [info("a"), info("b")] }, servers: ["srv", "rotto"] });
  const c = new Conversation("e1");
  assert.equal(await enableServer(c, api, "srv"), 2);
  assert.deepEqual([...c.mcpEnabled.keys()], ["srv"]);
  await assert.rejects(enableServer(c, api, "nonc"), /Server MCP non configurato: nonc/);
  await assert.rejects(enableServer(c, api, "rotto"), /non avviato/);
  assert.deepEqual([...c.mcpEnabled.keys()], ["srv"]);
});

test("disableServer toglie i tool; l'attivazione è per tab", async () => {
  const { api } = fakeApi();
  const a = new Conversation("d1");
  const b = new Conversation("d2");
  await enableServer(a, api, "srv");
  assert.deepEqual(Object.keys(buildMcpTools(a.mcpEnabled, api)), ["mcp__srv__echo"]);
  assert.deepEqual(Object.keys(buildMcpTools(b.mcpEnabled, api)), []);
  assert.equal(disableServer(a, "srv"), true);
  assert.equal(disableServer(a, "srv"), false);
  assert.deepEqual(Object.keys(buildMcpTools(a.mcpEnabled, api)), []);
});

test("refreshEnabled: rilegge i tool, toglie i server spariti, segnala gli errori e tiene l'elenco di prima", async () => {
  const { api, state } = fakeApi({ servers: ["srv", "andato", "giù"], tools: { srv: [info("a")], andato: [info("x")], "giù": [info("y")] } });
  const c = new Conversation("r1");
  for (const name of ["srv", "andato", "giù"]) await enableServer(c, api, name);

  state.servers = ["srv", "giù"];
  state.tools = { srv: [info("a"), info("nuovo")] }; // "giù" ora non risponde
  const report = await refreshEnabled(c, api);
  assert.deepEqual([...c.mcpEnabled.keys()].sort(), ["giù", "srv"]);
  assert.equal(c.mcpEnabled.get("srv")!.length, 2);
  assert.equal(c.mcpEnabled.get("giù")![0].name, "y", "elenco di prima");
  assert.equal(report.length, 2);
  assert.match(report.join("\n"), /andato: non più configurato, disattivato/);
  assert.match(report.join("\n"), /giù: .*non avviato.*resta attivo con i tool di prima/);
  assert.deepEqual(await refreshEnabled(new Conversation("r2"), api), []);
});
