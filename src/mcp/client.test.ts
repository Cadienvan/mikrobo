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
    if (Date.now() - t0 > ms) throw new Error("until: tempo scaduto");
    await wait(25);
  }
};
// Uno zombie (stato Z) è già terminato e aspetta solo di essere raccolto da init: su Linux non conta come vivo.
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    return fs.readFileSync(`/proc/${pid}/stat`, "utf-8").split(") ")[1]?.[0] !== "Z";
  } catch {
    return true; // niente /proc (es. macOS): vale kill(pid, 0)
  }
};

const managers: McpManager[] = [];
after(async () => {
  await Promise.all(managers.map((m) => m.closeAll()));
});

// Un manager su una lista di definizioni modificabile e con un registro degli avvii.
function setup(extra: Partial<McpServerDef> = {}, opts: { connectTimeoutMs?: number; callTimeoutMs?: number } = {}) {
  const log = path.join(tempDir(), "starts.log");
  const def: McpServerDef = {
    name: "t",
    source: "progetto",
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

test("avvio pigro: né costruire né configurare avviano un processo", async () => {
  const { manager, starts } = setup();
  assert.deepEqual(manager.info("t"), { status: "off" });
  manager.scan();
  await wait(150);
  assert.equal(starts(), 0);
});

test("elenco dei tool con paginazione e stato ready", async () => {
  const { manager } = setup();
  const tools = await manager.tools("t");
  assert.deepEqual(tools.map((t) => t.name), ["echo", "env", "fail", "slow", "crash", "pid"]);
  assert.equal(tools[0].description, "Ripete il testo");
  assert.deepEqual(tools[0].inputSchema, { type: "object", properties: { text: { type: "string" } } });
  assert.deepEqual(manager.info("t"), { status: "ready", tools: 6 });
});

test("chiamata: testo, errore del tool come isError, tool sconosciuto rifiutato", async () => {
  const { manager, text } = setup();
  assert.equal(await text("echo", { text: "ciao" }), "echo: ciao");
  assert.deepEqual(await manager.call("t", "fail", {}), { content: [{ type: "text", text: "fallito" }], isError: true });
  await assert.rejects(manager.call("t", "inesistente", {}), /Tool sconosciuto|inesistente/);
  assert.equal(manager.info("t").status, "ready", "un errore del tool non rompe la connessione");
});

test("un server non configurato dà un errore chiaro e non parte nulla", async () => {
  const { manager, starts } = setup();
  await assert.rejects(manager.call("altro", "echo", {}), /Server MCP non configurato: altro/);
  assert.equal(starts(), 0);
});

test("richieste concorrenti condividono un solo avvio", async () => {
  const { manager, starts } = setup();
  const [a, b, c] = await Promise.all([manager.tools("t"), manager.tools("t"), manager.call("t", "pid", {})]);
  assert.equal(a.length, b.length);
  assert.equal(c.isError, false);
  assert.equal(starts(), 1);
});

test("avvio fallito: errore con la coda di stderr, stato error, nessun blocco", async () => {
  const { manager } = setup({ args: [SERVER, "--exit"] });
  await assert.rejects(manager.tools("t"), /Server MCP "t" non avviato.*errore di avvio del server finto/s);
  const info = manager.info("t");
  assert.equal(info.status, "error");
  assert.match(info.error ?? "", /errore di avvio del server finto/);
});

test("comando inesistente: errore leggibile", async () => {
  const { manager } = setup({ command: "/non/esiste/mai", args: [] });
  await assert.rejects(manager.tools("t"), /non avviato.*ENOENT/s);
  assert.equal(manager.info("t").status, "error");
});

test("server che non risponde: timeout di connessione, stato error", async () => {
  const { manager, pids } = setup({ args: [SERVER, "--hang"] }, { connectTimeoutMs: 400 });
  const t0 = Date.now();
  await assert.rejects(manager.tools("t"), /non avviato: .*(nessuna risposta|timed out)/i);
  assert.ok(Date.now() - t0 < 3000);
  assert.equal(manager.info("t").status, "error");
  await until(() => !alive(pids()[0]), 6000); // il server bloccato non resta in vita
});

test("server che si blocca nell'elenco dei tool: errore, stato error, processo chiuso", async () => {
  const { manager, pids } = setup({ args: [SERVER, "--hang-list"] }, { connectTimeoutMs: 400 });
  await assert.rejects(manager.tools("t"), /non avviato/);
  assert.equal(manager.info("t").status, "error");
  await until(() => !alive(pids()[0]), 6000);
});

test("timeout di chiamata: errore chiaro, la connessione resta utilizzabile", async () => {
  const { manager, text } = setup({}, { callTimeoutMs: 300 });
  await manager.tools("t");
  await assert.rejects(manager.call("t", "slow", { ms: 5000 }), /Il server "t" non ha risposto entro/);
  assert.equal(manager.info("t").status, "ready");
  assert.equal(await text("echo", { text: "ancora vivo" }), "echo: ancora vivo");
});

test("annullamento con il segnale: la chiamata fallisce e il server resta connesso", async () => {
  const { manager, text } = setup();
  await manager.tools("t");
  const controller = new AbortController();
  setTimeout(() => controller.abort(new Error("fermato")), 100);
  await assert.rejects(manager.call("t", "slow", { ms: 5000 }, controller.signal), /fermato|abort/i);
  assert.equal(manager.info("t").status, "ready");
  assert.equal(await text("echo", { text: "ok" }), "echo: ok");
});

test("il server muore durante la chiamata: errore chiaro, stato error, la richiesta dopo si riconnette", async () => {
  const { manager, starts, text } = setup();
  const before = await text("pid");
  await assert.rejects(manager.call("t", "crash", {}), /Il server "t" si è chiuso durante la chiamata/);
  assert.equal(manager.info("t").status, "error");
  const after = await text("pid");
  assert.notEqual(after, before, "un processo nuovo");
  assert.equal(manager.info("t").status, "ready");
  assert.equal(starts(), 2);
});

test("il server muore tra una chiamata e l'altra: stato error, poi un solo tentativo per richiesta", async () => {
  const { manager, starts, text } = setup();
  const pid = Number(await text("pid"));
  process.kill(pid, "SIGKILL");
  await until(() => manager.info("t").status === "error");
  assert.match(manager.info("t").error ?? "", /si è chiuso/);
  assert.equal(manager.info("t").tools, undefined, "l'elenco dei tool non è più valido");
  assert.equal(starts(), 1, "nessuna riconnessione in autonomia");
  assert.equal(await text("echo", { text: "di nuovo" }), "echo: di nuovo");
  assert.equal(starts(), 2);
});

test("l'ambiente di MIKROBO non arriva al server, quello configurato sì", async () => {
  process.env.MIKROBO_SECRET_TEST = "non-deve-passare";
  try {
    const { text } = setup({ env: { EXTRA_TEST: "visibile", START_LOG: path.join(tempDir(), "l") } });
    assert.equal(await text("env", { name: "MIKROBO_SECRET_TEST" }), "MIKROBO_SECRET_TEST=(assente)");
    assert.equal(await text("env", { name: "EXTRA_TEST" }), "EXTRA_TEST=visibile");
    assert.ok(!(await text("env", { name: "PATH" })).endsWith("(assente)"), "l'ambiente minimo c'è");
  } finally {
    delete process.env.MIKROBO_SECRET_TEST;
  }
});

test("una definizione cambiata riavvia il server alla richiesta successiva", async () => {
  const { def, state, manager, starts, text } = setup();
  const first = await text("pid");
  state.servers = [{ ...def, args: [SERVER, "--immortal"] }];
  const second = await text("pid");
  assert.notEqual(second, first);
  assert.equal(starts(), 2);
  assert.equal(alive(Number(first)), false, "il vecchio processo è chiuso");
  await manager.closeAll();
});

test("reload: chiude i server cambiati o rimossi, lascia gli altri", async () => {
  const a = setup();
  const b = setup({ name: "u" });
  const manager = new McpManager({ load: () => ({ servers: [...a.state.servers, ...b.state.servers], problems: [] }) });
  managers.push(manager);
  const pidOf = async (name: string) => Number(((await manager.call(name, "pid", {})).content[0] as { text: string }).text);
  const pa = await pidOf("t");
  const pb = await pidOf("u");

  await manager.reload();
  assert.equal(manager.info("t").status, "ready");
  assert.equal(await pidOf("t"), pa, "invariato: stesso processo");

  b.state.servers = []; // "u" rimosso
  await manager.reload();
  assert.equal(manager.info("u").status, "off");
  await until(() => !alive(pb));
  assert.ok(alive(pa));
});

test("reload: un server con la definizione cambiata viene chiuso, e riparte alla richiesta dopo", async () => {
  const { def, state, manager, text } = setup();
  const before = Number(await text("pid"));
  state.servers = [{ ...def, args: [SERVER, "--immortal"] }];
  await manager.reload();
  assert.equal(manager.info("t").status, "off");
  await until(() => !alive(before));
  assert.notEqual(Number(await text("pid")), before);
});

test("closeAll durante l'avvio: aspetta la connessione e lascia finire le chiamate già partite", async () => {
  const { manager } = setup();
  const first = manager.call("t", "pid", {});
  const second = manager.call("t", "pid", {}); // si accoda alla stessa connessione in avvio
  await manager.closeAll();
  const pids = [await first, await second].map((r) => Number((r.content[0] as { text: string }).text));
  assert.equal(pids[0], pids[1], "una sola connessione");
  await until(() => !alive(pids[0]));
  assert.deepEqual(manager.info("t"), { status: "off" });
  assert.equal(((await manager.call("t", "echo", { text: "dopo" })).content[0] as { text: string }).text, "echo: dopo", "poi riparte");
});

test("closeAll termina i processi e riporta lo stato a off", async () => {
  const { manager, text } = setup();
  const pid = Number(await text("pid"));
  await manager.closeAll();
  await until(() => !alive(pid));
  assert.deepEqual(manager.info("t"), { status: "off" });
});

// Prova di uscita: un processo figlio di prova usa il manager con un server "immortale", poi esce o riceve un segnale.
function probe(mode: "exit" | "wait"): { child: ReturnType<typeof spawn>; serverPid: Promise<number> } {
  const script = path.join(tempDir(), "probe.mjs");
  fs.writeFileSync(
    script,
    `import { McpManager } from ${JSON.stringify(CLIENT_URL)};
const def = { name: "t", source: "progetto", command: process.execPath, args: [${JSON.stringify(SERVER)}, "--immortal"], env: {} };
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

test("all'uscita di MIKROBO il server non resta orfano", async () => {
  const { child, serverPid } = probe("exit");
  const pid = await serverPid;
  try {
    await Promise.race([new Promise((resolve) => child.on("exit", resolve)), wait(5000).then(() => Promise.reject(new Error("il processo di prova non è uscito")))]);
    await until(() => !alive(pid));
  } finally {
    child.kill("SIGKILL");
    if (alive(pid)) process.kill(pid, "SIGKILL");
  }
});

test("a un segnale di terminazione i server si chiudono e MIKROBO termina comunque per il segnale", async () => {
  const { child, serverPid } = probe("wait");
  const pid = await serverPid;
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    child.on("exit", (code, signal) => resolve({ code, signal })),
  );
  child.kill("SIGTERM");
  try {
    const result = await Promise.race([exited, wait(5000).then(() => "scaduto" as const)]);
    assert.deepEqual(result, { code: null, signal: "SIGTERM" });
    await until(() => !alive(pid));
  } finally {
    child.kill("SIGKILL"); // mai processi di prova rimasti in giro, anche se il test fallisce
    if (alive(pid)) process.kill(pid, "SIGKILL");
  }
});
