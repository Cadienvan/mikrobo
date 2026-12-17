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

// requestApproval writes an event to the real session file: in this process the append becomes a no-op.
fs.appendFileSync = () => {};
syncBuiltinESMExports();

const schema = (properties: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ type: "object", properties, ...extra });
const info = (name: string, over: Partial<McpToolInfo> = {}): McpToolInfo => ({ name, description: `description of ${name}`, inputSchema: schema(), ...over });
const text = (t: string, isError = false): McpCallResult => ({ content: [{ type: "text", text: t }], isError });

type Call = { server: string; tool: string; args: Record<string, unknown>; signal?: AbortSignal };
function fakeApi(over: { servers?: string[]; tools?: Record<string, McpToolInfo[]>; result?: McpCallResult | Error } = {}) {
  const calls: Call[] = [];
  const state = { servers: over.servers ?? ["srv"], tools: over.tools ?? { srv: [info("echo")] } };
  const api: McpApi = {
    scan: () => ({ servers: state.servers.map((name) => ({ name, source: "project", command: "x", args: [], env: {} }) as McpServerDef), problems: [] }),
    tools: async (name) => {
      if (!state.tools[name]) throw new Error(`MCP server "${name}" not started: test`);
      return state.tools[name];
    },
    call: async (server, tool, args, signal) => {
      calls.push({ server, tool, args, signal });
      if (over.result instanceof Error) throw over.result;
      return over.result ?? text(`response from ${tool}`);
    },
  };
  return { api, calls, state };
}

// Answers the conversation's next approval request.
async function answer(conversation: Conversation, how: "yes" | "no" | "always"): Promise<{ title: string; detail?: string }> {
  for (let i = 0; i < 200 && !conversation.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  const [pending] = conversation.pending;
  assert.ok(pending, "no approval request");
  runIn(conversation, () => answerApproval(pending.id, how));
  return pending.request;
}
const ctx = (agentId = "main") => ({ agentId, signal: new AbortController().signal });
const exec = (conversation: Conversation, tool: { exec: Function }, args: Record<string, unknown>, c = ctx()) =>
  runIn(conversation, () => tool.exec(args, c) as Promise<string>);

test("toolName: prefix, sanitized characters, empty", () => {
  assert.equal(toolName("srv", "echo", new Set()), "mcp__srv__echo");
  assert.equal(toolName("srv", "read file.txt/x", new Set()), "mcp__srv__read_file_txt_x");
  assert.equal(toolName("srv", "café-ready_ok", new Set()), "mcp__srv__caf_-ready_ok");
  assert.equal(toolName("srv", "", new Set()), "mcp__srv__tool");
});

test("toolName: collisions resolve deterministically", () => {
  const taken = new Set<string>();
  const names = ["a b", "a_b", "a.b"].map((t) => {
    const n = toolName("srv", t, taken);
    taken.add(n);
    return n;
  });
  assert.deepEqual(names, ["mcp__srv__a_b", "mcp__srv__a_b_2", "mcp__srv__a_b_3"]);
});

test("toolName: over 64 characters it is cut with a stable, distinct hash", () => {
  const long = "x".repeat(80);
  const a = toolName("srv", long + "A", new Set());
  const b = toolName("srv", long + "B", new Set());
  assert.ok(a.length <= MAX_TOOL_NAME && b.length <= MAX_TOOL_NAME);
  assert.notEqual(a, b, "long names with the same start stay distinct");
  assert.equal(toolName("srv", long + "A", new Set()), a, "stable");
  const taken = new Set([a]);
  const again = toolName("srv", long + "A", taken);
  assert.notEqual(again, a);
  assert.ok(again.length <= MAX_TOOL_NAME);
});

test("resultToText: text, multiple parts, resources with text, non-text content omitted", () => {
  assert.equal(resultToText(text("hello")), "hello");
  assert.equal(
    resultToText({ content: [{ type: "text", text: "one" }, { type: "image", data: "xxx" }, { type: "resource", resource: { uri: "u", text: "inside" } }, { type: "resource", resource: { uri: "u", blob: "b" } }, { type: "audio" }, "huh", null], isError: false }),
    "one\n[image content omitted]\ninside\n[resource content omitted]\n[audio content omitted]\n[unknown content omitted]\n[unknown content omitted]",
  );
});

test("resultToText: empty, truncated, and a tool error becomes an exception", () => {
  assert.equal(resultToText({ content: [], isError: false }), "(no content)");
  assert.throws(() => resultToText({ content: [], isError: true }), /the tool returned an error/);
  assert.throws(() => resultToText(text("failed", true)), /^Error: failed$/);
  const long = resultToText(text("a".repeat(MAX_RESULT_CHARS + 10)));
  assert.equal(long, "a".repeat(MAX_RESULT_CHARS) + `\n${TRUNCATED_RESULT}`);
});

test("buildMcpTools: only enabled servers, sorted, with name, description and schema", () => {
  const { api } = fakeApi();
  const enabled = new Map<string, McpToolInfo[]>([
    ["zeta", [info("b"), info("a", { inputSchema: schema({ text: { type: "string" } }, { required: ["text"] }) })]],
    ["alfa", [info("x")]],
  ]);
  const tools = buildMcpTools(enabled, api);
  assert.deepEqual(Object.keys(tools), ["mcp__alfa__x", "mcp__zeta__a", "mcp__zeta__b"]);
  const a = tools["mcp__zeta__a"].function;
  assert.equal(a.name, "mcp__zeta__a");
  assert.equal(a.description, `[MCP · zeta] description of a ${UNTRUSTED_NOTE}`);
  assert.deepEqual(a.parameters, schema({ text: { type: "string" } }, { required: ["text"] }));
  assert.deepEqual(buildMcpTools(new Map(), api), {}, "no enabled server, no tools");
});

test("buildMcpTools: long description cut but the note stays; odd schema replaced by an empty one", () => {
  const { api } = fakeApi();
  const tools = buildMcpTools(new Map([["s", [info("a", { description: "d ".repeat(1000) }), info("b", { inputSchema: { type: "string" } }), info("c", { description: "", inputSchema: { type: "object" } })]]]), api);
  const a = tools["mcp__s__a"].function.description!;
  assert.ok(a.endsWith(UNTRUSTED_NOTE) && a.length < MAX_DESCRIPTION_CHARS + 120);
  assert.deepEqual(tools["mcp__s__b"].function.parameters, { type: "object", properties: {} });
  assert.deepEqual(tools["mcp__s__c"].function.parameters, { type: "object", properties: {} });
  assert.equal(tools["mcp__s__c"].function.description, `[MCP · s] ${UNTRUSTED_NOTE}`);
});

test("buildMcpTools: the same name on two servers stays distinct; so do two names that sanitize the same", () => {
  const { api } = fakeApi();
  const tools = buildMcpTools(new Map([["a", [info("x")]], ["b", [info("x"), info("y z"), info("y_z")]]]), api);
  assert.deepEqual(Object.keys(tools), ["mcp__a__x", "mcp__b__x", "mcp__b__y_z", "mcp__b__y_z_2"]);
});

test("call: asks for approval with title and arguments, then calls the server with the same arguments", async () => {
  const { api, calls } = fakeApi({ result: text("done") });
  const c = new Conversation("s1");
  const tool = buildMcpTools(new Map([["srv", [info("echo")]]]), api)["mcp__srv__echo"];
  const pending = exec(c, tool, { text: "hello", n: 2 });
  const request = await answer(c, "yes");
  assert.equal(request.title, "call the MCP tool srv: echo");
  assert.equal(request.detail, JSON.stringify({ text: "hello", n: 2 }, null, 2));
  assert.equal(await pending, "done");
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].server, calls[0].tool, calls[0].args], ["srv", "echo", { text: "hello", n: 2 }]);
});

test("a denial does not reach the server and returns an explicit denial", async () => {
  const { api, calls } = fakeApi();
  const c = new Conversation("s2");
  const tool = buildMcpTools(new Map([["srv", [info("echo")]]]), api)["mcp__srv__echo"];
  const pending = exec(c, tool, {});
  await answer(c, "no");
  assert.match(await pending, /^DENY: the user denied it\. Operation denied, do not retry\.$/);
  assert.equal(calls.length, 0);
});

test('"always" covers that tool of that server, in that tab, and not the others', async () => {
  const { api, calls } = fakeApi();
  const c = new Conversation("s3");
  const tools = buildMcpTools(new Map([["srv", [info("echo"), info("other")]], ["srv2", [info("echo")]]]), api);
  const first = exec(c, tools["mcp__srv__echo"], {});
  await answer(c, "always");
  await first;
  assert.equal(await exec(c, tools["mcp__srv__echo"], {}), "response from echo", "the second call asks nothing");
  assert.equal(c.pending.length, 0);

  const other = exec(c, tools["mcp__srv__other"], {});
  assert.equal((await answer(c, "yes")).title, "call the MCP tool srv: other", "another tool asks");
  await other;
  const otherServer = exec(c, tools["mcp__srv2__echo"], {});
  assert.equal((await answer(c, "yes")).title, "call the MCP tool srv2: echo", "the same tool on another server asks");
  await otherServer;

  const c2 = new Conversation("s3b");
  const elsewhere = exec(c2, tools["mcp__srv__echo"], {});
  await answer(c2, "yes");
  await elsewhere;
  assert.equal(calls.length, 5);
});

test("cancelling while waiting for approval stops without calling the server", async () => {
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

test("the request carries the calling agent's id", async () => {
  const { api } = fakeApi();
  const c = new Conversation("s5");
  const tool = buildMcpTools(new Map([["srv", [info("echo")]]]), api)["mcp__srv__echo"];
  const pending = exec(c, tool, {}, ctx("agent-xyz"));
  for (let i = 0; i < 100 && !c.pending.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(c.pending[0].request.agentId, "agent-xyz");
  await answer(c, "yes");
  await pending;
});

test("a tool or server error arrives as an exception, after approval", async () => {
  const c = new Conversation("s6");
  const failing = buildMcpTools(new Map([["srv", [info("echo")]]]), fakeApi({ result: text("failed", true) }).api)["mcp__srv__echo"];
  const a = exec(c, failing, {});
  await answer(c, "yes");
  await assert.rejects(a, /^Error: failed$/);

  const broken = buildMcpTools(new Map([["srv", [info("echo")]]]), fakeApi({ result: new Error('Server "srv" did not respond within 60 s') }).api)["mcp__srv__echo"];
  const b = exec(c, broken, {});
  await answer(c, "yes");
  await assert.rejects(b, /did not respond within 60 s/);
});

test("enableServer: lists the server's tools and remembers them for the tab; an unknown or broken one enables nothing", async () => {
  const { api } = fakeApi({ tools: { srv: [info("a"), info("b")] }, servers: ["srv", "broken"] });
  const c = new Conversation("e1");
  assert.equal(await enableServer(c, api, "srv"), 2);
  assert.deepEqual([...c.mcpEnabled.keys()], ["srv"]);
  await assert.rejects(enableServer(c, api, "nope"), /MCP server not configured: nope/);
  await assert.rejects(enableServer(c, api, "broken"), /not started/);
  assert.deepEqual([...c.mcpEnabled.keys()], ["srv"]);
});

test("disableServer removes the tools; activation is per tab", async () => {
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

test("refreshEnabled: rereads tools, removes vanished servers, reports errors and keeps the previous list", async () => {
  const { api, state } = fakeApi({ servers: ["srv", "gone", "down"], tools: { srv: [info("a")], gone: [info("x")], "down": [info("y")] } });
  const c = new Conversation("r1");
  for (const name of ["srv", "gone", "down"]) await enableServer(c, api, name);

  state.servers = ["srv", "down"];
  state.tools = { srv: [info("a"), info("new")] }; // "down" no longer responds
  const report = await refreshEnabled(c, api);
  assert.deepEqual([...c.mcpEnabled.keys()].sort(), ["down", "srv"]);
  assert.equal(c.mcpEnabled.get("srv")!.length, 2);
  assert.equal(c.mcpEnabled.get("down")![0].name, "y", "previous list");
  assert.equal(report.length, 2);
  assert.match(report.join("\n"), /gone: no longer configured, disabled/);
  assert.match(report.join("\n"), /down: .*not started.*stays enabled with the previous tools/);
  assert.deepEqual(await refreshEnabled(new Conversation("r2"), api), []);
});
