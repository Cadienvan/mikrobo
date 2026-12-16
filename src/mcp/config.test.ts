import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, setTierConfig } from "../config.js";
import { MAX_SERVER_NAME, loadMcpConfig, projectMcpFile } from "./config.js";

const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-mcp-")));
const put = (file: string, content: unknown): string => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
  return file;
};
const setup = (install?: unknown, project?: unknown) => {
  const root = tempDir();
  const ws = tempDir();
  const installFile = path.join(root, "mikrobo.config.json");
  if (install !== undefined) put(installFile, install);
  if (project !== undefined) put(projectMcpFile(ws), project);
  return { installFile, ws };
};
const names = (scan: { servers: { name: string }[] }) => scan.servers.map((s) => s.name);

test("nessun file: nessun server e nessun problema", () => {
  const { installFile, ws } = setup();
  assert.deepEqual(loadMcpConfig(installFile, ws), { servers: [], problems: [] });
});

test("una voce valida: valori di default per args ed env, command ripulito", () => {
  const { installFile, ws } = setup({ mcpServers: { files: { command: "  npx  " } } });
  const scan = loadMcpConfig(installFile, ws);
  assert.deepEqual(scan.servers, [{ name: "files", source: "installazione", command: "npx", args: [], env: {} }]);
  assert.deepEqual(scan.problems, []);
});

test("args ed env vengono letti; type stdio è ammesso", () => {
  const { installFile, ws } = setup(undefined, { mcpServers: { s: { type: "stdio", command: "x", args: ["-y", "pkg"], env: { K: "v" } } } });
  const [server] = loadMcpConfig(installFile, ws).servers;
  assert.deepEqual([server.source, server.args, server.env], ["progetto", ["-y", "pkg"], { K: "v" }]);
});

test("installazione e progetto si fondono: il progetto vince per nome, il resto resta", () => {
  const { installFile, ws } = setup(
    { mcpServers: { a: { command: "da-installazione" }, b: { command: "solo-installazione" } } },
    { mcpServers: { a: { command: "da-progetto" }, c: { command: "solo-progetto" } } },
  );
  const scan = loadMcpConfig(installFile, ws);
  assert.deepEqual(scan.servers.map((s) => [s.name, s.command, s.source]), [
    ["a", "da-progetto", "progetto"],
    ["b", "solo-installazione", "installazione"],
    ["c", "solo-progetto", "progetto"],
  ]);
});

test("una voce di progetto non valida oscura quella dell'installazione con lo stesso nome", () => {
  const { installFile, ws } = setup({ mcpServers: { a: { command: "x" }, b: { command: "y" } } }, { mcpServers: { a: { command: 5 } } });
  const scan = loadMcpConfig(installFile, ws);
  assert.deepEqual(names(scan), ["b"]);
  assert.equal(scan.problems.length, 1);
  assert.match(scan.problems[0], /\.mikrobo\/mcp\.json, server "a": manca command/);
});

test("gli errori di validazione sono per voce e non fermano le altre", () => {
  const { installFile, ws } = setup({
    mcpServers: {
      ok: { command: "x" },
      senzaCommand: {},
      vuoto: { command: "   " },
      argsNonLista: { command: "x", args: "-y" },
      argsNonStringhe: { command: "x", args: ["a", 1] },
      envNonOggetto: { command: "x", env: ["a"] },
      envNonStringhe: { command: "x", env: { K: 1 } },
      remoto: { url: "https://example.com/mcp" },
      http: { type: "http", command: "x" },
      nonOggetto: "x",
    },
  });
  const scan = loadMcpConfig(installFile, ws);
  assert.deepEqual(names(scan), ["ok"]);
  const text = scan.problems.join("\n");
  for (const fragment of ["manca command", "args deve essere", "env deve essere", "non sono supportati", 'trasporto "http" non supportato', "deve essere un oggetto"]) {
    assert.ok(text.includes(fragment), fragment);
  }
  assert.equal(scan.problems.length, 9);
});

test("nomi non validi: __, spazi, vuoto, troppo lungo; ammessi - e _ singoli", () => {
  const { installFile, ws } = setup({
    mcpServers: {
      "a__b": { command: "x" },
      "a b": { command: "x" },
      "": { command: "x" },
      ["n".repeat(MAX_SERVER_NAME + 1)]: { command: "x" },
      "-a": { command: "x" },
      "mio-server_2": { command: "x" },
      [`${"n".repeat(MAX_SERVER_NAME)}`]: { command: "x" },
    },
  });
  const scan = loadMcpConfig(installFile, ws);
  assert.deepEqual(names(scan), ["mio-server_2", "n".repeat(MAX_SERVER_NAME)].sort((a, b) => a.localeCompare(b)));
  assert.equal(scan.problems.length, 5);
  assert.ok(scan.problems.every((p) => p.includes("nome non valido")));
});

test("JSON non valido o illeggibile: un problema per file, nessuna eccezione", () => {
  const { installFile, ws } = setup("{ non json", "[1,2");
  const scan = loadMcpConfig(installFile, ws);
  assert.deepEqual(scan.servers, []);
  assert.equal(scan.problems.length, 2);
  assert.match(scan.problems[0], /mikrobo\.config\.json: non è un JSON valido/);
  assert.match(scan.problems[1], /\.mikrobo\/mcp\.json: non è un JSON valido/);

  const dir = setup();
  fs.mkdirSync(projectMcpFile(dir.ws), { recursive: true }); // una cartella al posto del file
  assert.match(loadMcpConfig(dir.installFile, dir.ws).problems[0], /file illeggibile/);
});

test("mcpServers che non è un oggetto, o file con altra forma, danno un problema o niente", () => {
  assert.match(loadMcpConfig(...Object.values(setup({ mcpServers: [] })) as [string, string]).problems[0], /mcpServers deve essere un oggetto/);
  assert.deepEqual(loadMcpConfig(...Object.values(setup({ models: {} }, [1])) as [string, string]), { servers: [], problems: [] });
});

test("i valori di env non compaiono mai nei problemi", () => {
  const { installFile, ws } = setup({ mcpServers: { s: { command: "x", env: { TOKEN: "SEGRETO-123", N: 5 } }, t: { command: 7, env: { TOKEN: "SEGRETO-123" } } } });
  const scan = loadMcpConfig(installFile, ws);
  assert.ok(scan.problems.length >= 2);
  assert.ok(!scan.problems.join("\n").includes("SEGRETO-123"));
});

test("l'ordine dei server è per nome", () => {
  const { installFile, ws } = setup({ mcpServers: { zeta: { command: "x" }, alfa: { command: "x" }, Mu: { command: "x" } } });
  assert.deepEqual(names(loadMcpConfig(installFile, ws)), ["alfa", "Mu", "zeta"]);
});

test("loadConfig conserva mcpServers e il vecchio formato dei tier continua a funzionare", () => {
  const file = path.join(tempDir(), "mikrobo.config.json");
  put(file, { models: { high: "modello-vecchio", low: { model: "m", effort: "off" } }, mcpServers: { s: { command: "x" } } });
  assert.deepEqual(loadConfig(file), {
    models: { high: { model: "modello-vecchio" }, low: { model: "m", effort: "off" } },
    mcpServers: { s: { command: "x" } },
  });
});

test("loadConfig: mcpServers non oggetto scartato; file mancante o rotto restituisce la config vuota", () => {
  const dir = tempDir();
  assert.deepEqual(loadConfig(put(path.join(dir, "a.json"), { models: {}, mcpServers: [1] })), { models: {} });
  assert.deepEqual(loadConfig(path.join(dir, "assente.json")), { models: {} });
  assert.deepEqual(loadConfig(put(path.join(dir, "b.json"), "{ rotto")), { models: {} });
});

test("setTierConfig non cancella i server MCP dal file", () => {
  const file = path.join(tempDir(), "mikrobo.config.json");
  put(file, { models: { low: { model: "m" } }, mcpServers: { s: { command: "x", args: ["a"], env: { K: "v" } } } });
  setTierConfig("high", { model: "grande", effort: "high" }, file);
  const written = JSON.parse(fs.readFileSync(file, "utf-8"));
  assert.deepEqual(written.mcpServers, { s: { command: "x", args: ["a"], env: { K: "v" } } });
  assert.deepEqual(written.models, { low: { model: "m" }, high: { model: "grande", effort: "high" } });
});

test("l'esempio di configurazione è valido: i tier si leggono e il server di esempio passa la validazione", () => {
  const example = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "mikrobo.config.example.json");
  const scan = loadMcpConfig(example, tempDir());
  assert.deepEqual(scan.problems, []);
  assert.deepEqual(scan.servers.map((s) => [s.name, s.command]), [["esempio-sostituiscimi", "npx"]]);
  assert.equal(loadConfig(example).models.high?.effort, "high");
});
