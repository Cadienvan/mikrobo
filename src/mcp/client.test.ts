import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { McpManager } from "./client.js";
import type { McpServerDef } from "./config.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(here, "test-server.js");
const CLIENT_URL = pathToFileURL(path.join(here, "client.js")).href;

const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-mcpc-")));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (cond: () => boolean, ms = 4000): Promise<void> => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("until: timed out");
    await wait(25);
  }
};
// A zombie (state Z) has already terminated and only waits to be reaped by init: on Linux it does not count as alive.
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    return fs.readFileSync(`/proc/${pid}/stat`, "utf-8").split(") ")[1]?.[0] !== "Z";
  } catch {
    return true; // no /proc (e.g. macOS): kill(pid, 0) decides
  }
};

const managers: McpManager[] = [];
after(async () => {
  await Promise.all(managers.map((m) => m.closeAll()));
});

// A manager over a mutable list of definitions, with a log of starts.
function setup(extra: Partial<McpServerDef> = {}, opts: { connectTimeoutMs?: number; callTimeoutMs?: number } = {}) {
  const log = path.join(tempDir(), "starts.log");
  const def: McpServerDef = {
    name: "t",
    source: "project",
    command: process.execPath,
    args: [SERVER],
    env: { START_LOG: log },
    ...extra,
  };
  const state = { servers: [def] };
  const manager = new McpManager({ load: () => ({ servers: state.servers, problems: [] }), ...opts });
  managers.push(manager);
  const pids = (): number[] => (fs.existsSync(log) ? fs.readFileSync(log, "utf-8").split("\n").filter(Boolean).map(Number) : []);
  const starts = () => pids().length;
  const text = async (tool: string, args: Record<string, unknown> = {}) =>
    ((await manager.call("t", tool, args)).content[0] as { text: string }).text;
  return { def, state, manager, starts, pids, text };
}

test("lazy start: neither constructing nor configuring starts a process", async () => {
  const { manager, starts } = setup();
  assert.deepEqual(manager.info("t"), { status: "off" });
  manager.scan();
  await wait(150);
  assert.equal(starts(), 0);
});

test("tool list with pagination and ready status", async () => {
  const { manager } = setup();
  const tools = await manager.tools("t");
  assert.deepEqual(tools.map((t) => t.name), ["echo", "env", "fail", "slow", "crash", "pid"]);
  assert.equal(tools[0].description, "Repeats the text");
  assert.deepEqual(tools[0].inputSchema, { type: "object", properties: { text: { type: "string" } } });
  assert.deepEqual(manager.info("t"), { status: "ready", tools: 6 });
});

test("call: text, tool error as isError, unknown tool rejected", async () => {
  const { manager, text } = setup();
  assert.equal(await text("echo", { text: "hello" }), "echo: hello");
  assert.deepEqual(await manager.call("t", "fail", {}), { content: [{ type: "text", text: "failed" }], isError: true });
  await assert.rejects(manager.call("t", "nonexistent", {}), /Unknown tool|nonexistent/);
  assert.equal(manager.info("t").status, "ready", "a tool error does not break the connection");
});

test("an unconfigured server gives a clear error and nothing starts", async () => {
  const { manager, starts } = setup();
  await assert.rejects(manager.call("other", "echo", {}), /MCP server not configured: other/);
  assert.equal(starts(), 0);
});

test("concurrent requests share a single start", async () => {
  const { manager, starts } = setup();
  const [a, b, c] = await Promise.all([manager.tools("t"), manager.tools("t"), manager.call("t", "pid", {})]);
  assert.equal(a.length, b.length);
  assert.equal(c.isError, false);
  assert.equal(starts(), 1);
});

test("failed start: error with the stderr tail, error status, no hang", async () => {
  const { manager } = setup({ args: [SERVER, "--exit"] });
  await assert.rejects(manager.tools("t"), /MCP server "t" not started.*fake server startup error/s);
  const info = manager.info("t");
  assert.equal(info.status, "error");
  assert.match(info.error ?? "", /fake server startup error/);
});

test("nonexistent command: readable error", async () => {
  const { manager } = setup({ command: "/does/not/exist", args: [] });
  await assert.rejects(manager.tools("t"), /not started.*ENOENT/s);
  assert.equal(manager.info("t").status, "error");
});

test("unresponsive server: connection timeout, error status", async () => {
  const { manager, pids } = setup({ args: [SERVER, "--hang"] }, { connectTimeoutMs: 400 });
  const t0 = Date.now();
  await assert.rejects(manager.tools("t"), /not started: .*(no response|timed out)/i);
  assert.ok(Date.now() - t0 < 3000);
  assert.equal(manager.info("t").status, "error");
  await until(() => !alive(pids()[0]), 6000); // the stuck server does not stay alive
});

test("server that hangs listing tools: error, error status, process closed", async () => {
  const { manager, pids } = setup({ args: [SERVER, "--hang-list"] }, { connectTimeoutMs: 400 });
  await assert.rejects(manager.tools("t"), /not started/);
  assert.equal(manager.info("t").status, "error");
  await until(() => !alive(pids()[0]), 6000);
});

test("call timeout: clear error, the connection stays usable", async () => {
  const { manager, text } = setup({}, { callTimeoutMs: 300 });
  await manager.tools("t");
  await assert.rejects(manager.call("t", "slow", { ms: 5000 }), /Server "t" did not respond within/);
  assert.equal(manager.info("t").status, "ready");
  assert.equal(await text("echo", { text: "still alive" }), "echo: still alive");
});

test("cancelling via the signal: the call fails and the server stays connected", async () => {
  const { manager, text } = setup();
  await manager.tools("t");
  const controller = new AbortController();
  setTimeout(() => controller.abort(new Error("stopped")), 100);
  await assert.rejects(manager.call("t", "slow", { ms: 5000 }, controller.signal), /stopped|abort/i);
  assert.equal(manager.info("t").status, "ready");
  assert.equal(await text("echo", { text: "ok" }), "echo: ok");
});

test("the server dies during the call: clear error, error status, the next request reconnects", async () => {
  const { manager, starts, text } = setup();
  const before = await text("pid");
  await assert.rejects(manager.call("t", "crash", {}), /Server "t" closed during the call/);
  assert.equal(manager.info("t").status, "error");
  const after = await text("pid");
  assert.notEqual(after, before, "a new process");
  assert.equal(manager.info("t").status, "ready");
  assert.equal(starts(), 2);
});

test("the server dies between calls: error status, then one attempt per request", async () => {
  const { manager, starts, text } = setup();
  const pid = Number(await text("pid"));
  process.kill(pid, "SIGKILL");
  await until(() => manager.info("t").status === "error");
  assert.match(manager.info("t").error ?? "", /closed/);
  assert.equal(manager.info("t").tools, undefined, "the tool list is no longer valid");
  assert.equal(starts(), 1, "no autonomous reconnection");
  assert.equal(await text("echo", { text: "again" }), "echo: again");
  assert.equal(starts(), 2);
});

test("MIKROBO's environment does not reach the server, the configured one does", async () => {
  process.env.MIKROBO_SECRET_TEST = "must-not-pass";
  try {
    const { text } = setup({ env: { EXTRA_TEST: "visible", START_LOG: path.join(tempDir(), "l") } });
    assert.equal(await text("env", { name: "MIKROBO_SECRET_TEST" }), "MIKROBO_SECRET_TEST=(missing)");
    assert.equal(await text("env", { name: "EXTRA_TEST" }), "EXTRA_TEST=visible");
    assert.ok(!(await text("env", { name: "PATH" })).endsWith("(missing)"), "the minimal environment is there");
  } finally {
    delete process.env.MIKROBO_SECRET_TEST;
  }
});

test("a changed definition restarts the server on the next request", async () => {
  const { def, state, manager, starts, text } = setup();
  const first = await text("pid");
  state.servers = [{ ...def, args: [SERVER, "--immortal"] }];
  const second = await text("pid");
  assert.notEqual(second, first);
  assert.equal(starts(), 2);
  assert.equal(alive(Number(first)), false, "the old process is closed");
  await manager.closeAll();
});

test("reload: closes changed or removed servers, leaves the others", async () => {
  const a = setup();
  const b = setup({ name: "u" });
  const manager = new McpManager({ load: () => ({ servers: [...a.state.servers, ...b.state.servers], problems: [] }) });
  managers.push(manager);
  const pidOf = async (name: string) => Number(((await manager.call(name, "pid", {})).content[0] as { text: string }).text);
  const pa = await pidOf("t");
  const pb = await pidOf("u");

  await manager.reload();
  assert.equal(manager.info("t").status, "ready");
  assert.equal(await pidOf("t"), pa, "unchanged: same process");

  b.state.servers = []; // "u" removed
  await manager.reload();
  assert.equal(manager.info("u").status, "off");
  await until(() => !alive(pb));
  assert.ok(alive(pa));
});

test("reload: a server with a changed definition is closed, and restarts on the next request", async () => {
  const { def, state, manager, text } = setup();
  const before = Number(await text("pid"));
  state.servers = [{ ...def, args: [SERVER, "--immortal"] }];
  await manager.reload();
  assert.equal(manager.info("t").status, "off");
  await until(() => !alive(before));
  assert.notEqual(Number(await text("pid")), before);
});

test("closeAll during startup: waits for the connection and lets in-flight calls finish", async () => {
  const { manager } = setup();
  const first = manager.call("t", "pid", {});
  const second = manager.call("t", "pid", {}); // queues on the same connection being started
  await manager.closeAll();
  const pids = [await first, await second].map((r) => Number((r.content[0] as { text: string }).text));
  assert.equal(pids[0], pids[1], "a single connection");
  await until(() => !alive(pids[0]));
  assert.deepEqual(manager.info("t"), { status: "off" });
  assert.equal(((await manager.call("t", "echo", { text: "after" })).content[0] as { text: string }).text, "echo: after", "then restarts");
});

test("closeAll terminates the processes and resets the status to off", async () => {
  const { manager, text } = setup();
  const pid = Number(await text("pid"));
  await manager.closeAll();
  await until(() => !alive(pid));
  assert.deepEqual(manager.info("t"), { status: "off" });
});

// Exit probe: a child test process uses the manager with an "immortal" server, then exits or receives a signal.
function probe(mode: "exit" | "wait"): { child: ReturnType<typeof spawn>; serverPid: Promise<number> } {
  const script = path.join(tempDir(), "probe.mjs");
  fs.writeFileSync(
    script,
    `import { McpManager } from ${JSON.stringify(CLIENT_URL)};
const def = { name: "t", source: "project", command: process.execPath, args: [${JSON.stringify(SERVER)}, "--immortal"], env: {} };
const m = new McpManager({ load: () => ({ servers: [def], problems: [] }) });
const r = await m.call("t", "pid", {});
console.log("PID " + r.content[0].text);
${mode === "exit" ? "process.exit(0);" : "setInterval(() => {}, 1e9);"}
`,
  );
  const child = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "inherit"] });
  const serverPid = new Promise<number>((resolve, reject) => {
    let out = "";
    child.stdout!.on("data", (chunk) => {
      out += chunk;
      const m = out.match(/PID (\d+)/);
      if (m) resolve(Number(m[1]));
    });
    child.on("error", reject);
  });
  return { child, serverPid };
}

test("when MIKROBO exits the server is not left orphaned", async () => {
  const { child, serverPid } = probe("exit");
  const pid = await serverPid;
  try {
    await Promise.race([new Promise((resolve) => child.on("exit", resolve)), wait(5000).then(() => Promise.reject(new Error("the probe process did not exit")))]);
    await until(() => !alive(pid));
  } finally {
    child.kill("SIGKILL");
    if (alive(pid)) process.kill(pid, "SIGKILL");
  }
});

test("on a termination signal the servers close and MIKROBO still terminates by the signal", async () => {
  const { child, serverPid } = probe("wait");
  const pid = await serverPid;
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    child.on("exit", (code, signal) => resolve({ code, signal })),
  );
  child.kill("SIGTERM");
  try {
    const result = await Promise.race([exited, wait(5000).then(() => "timed out" as const)]);
    assert.deepEqual(result, { code: null, signal: "SIGTERM" });
    await until(() => !alive(pid));
  } finally {
    child.kill("SIGKILL"); // never leave probe processes around, even if the test fails
    if (alive(pid)) process.kill(pid, "SIGKILL");
  }
});
