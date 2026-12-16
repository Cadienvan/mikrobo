import { after, test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Conversation } from "../conversation.js";

// Il workspace si fissa all'import di paths.ts: si cambia cartella prima di caricare i comandi.
const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "mcp", "test-server.js");
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-cmd-mcp-")));
const projectFile = path.join(ws, ".mikrobo", "mcp.json");
const writeServers = (servers: Record<string, unknown>) => {
  fs.mkdirSync(path.dirname(projectFile), { recursive: true });
  fs.writeFileSync(projectFile, JSON.stringify({ mcpServers: servers }));
};
const good = { command: process.execPath, args: [SERVER] };
process.chdir(ws);

const { runCommand } = await import("./index.js");
const { mcp } = await import("../mcp/default.js");
const { loadMcpConfig } = await import("../mcp/config.js");
const { CONFIG_FILE } = await import("../config.js");
const { ROOT_DIR } = await import("../agents/constants.js");
const { ruleFileIn } = await import("../rules/rules.js");
const { resetSession } = await import("../lifecycle.js");

after(() => mcp.closeAll());

const run = async (conversation: Conversation, input: string) => (await runCommand(input, { conversation }))!;
// I server dell'installazione sul computer di chi esegue i test non devono falsare le attese.
const installHasServers = loadMcpConfig(CONFIG_FILE, ws).servers.some((s) => s.source === "installazione");

test("/mcp senza server spiega dove configurarli", { skip: installHasServers && "la configurazione dell'installazione ha già server MCP" }, async () => {
  assert.match(await run(new Conversation("c0"), "/mcp"), /Nessun server MCP configurato.*mcpServers.*\.mikrobo\/mcp\.json/s);
});

test("/mcp elenca i server con origine e stato, e i problemi della configurazione", async () => {
  writeServers({ files: good, fileb: good, bad: { command: "/non/esiste/mai" }, rotto: { args: [] } });
  const out = await run(new Conversation("c1"), "/mcp");
  assert.match(out, /- `files` · progetto · off · non attivo/);
  assert.match(out, /- `bad` · progetto · off · non attivo/);
  assert.match(out, /Problemi:\n- \.mikrobo\/mcp\.json, server "rotto": manca command/);
  assert.ok(!out.includes("`rotto` ·"), "un server non valido non è elencato");
});

test("/mcp enable avvia il server e lo attiva solo in questa tab", async () => {
  const a = new Conversation("c2a");
  const b = new Conversation("c2b");
  assert.match(await run(a, "/mcp enable files"), /Server `files` attivato in questa tab: 6 tool\. Ogni chiamata chiede la tua approvazione\./);
  assert.deepEqual([...a.mcpEnabled.keys()], ["files"]);
  assert.deepEqual([...b.mcpEnabled.keys()], []);
  assert.match(await run(a, "/mcp"), /- `files` · progetto · ready · attivo \(6 tool\)/);
  assert.match(await run(b, "/mcp"), /- `files` · progetto · ready · non attivo/, "il processo è condiviso, l'attivazione no");
});

test("/mcp accetta un prefisso univoco e rifiuta quello ambiguo o sconosciuto", async () => {
  const c = new Conversation("c3");
  assert.match(await run(c, "/mcp enable fileb"), /`fileb` attivato/);
  assert.match(await run(c, "/mcp enable ba"), /Errore in \/mcp: Server MCP "bad" non avviato/, "prefisso di un solo server");
  assert.match(await run(c, "/mcp enable file"), /Errore in \/mcp: Nome ambiguo: file \(fileb, files\)/);
  assert.match(await run(c, "/mcp enable zzz"), /Errore in \/mcp: Server MCP non configurato: zzz/);
});

test("/mcp enable su un server che non parte dà un errore, non lo attiva e lo mostra in errore", async () => {
  const c = new Conversation("c4");
  assert.match(await run(c, "/mcp enable bad"), /Errore in \/mcp: Server MCP "bad" non avviato.*ENOENT/s);
  assert.equal(c.mcpEnabled.has("bad"), false);
  assert.match(await run(c, "/mcp"), /- `bad` · progetto · errore: .*non avviato.* · non attivo/);
});

test("/mcp tools elenca i tool anche senza attivare, e lo dice", async () => {
  const c = new Conversation("c5");
  const out = await run(c, "/mcp tools files");
  assert.match(out, /^Tool di `files`:\n- `echo` — Ripete il testo\n/);
  assert.match(out, /- `pid` — Pid del processo/);
  assert.match(out, /Non è attivo in questa tab: `\/mcp enable files`/);
  assert.equal(c.mcpEnabled.size, 0, "elencare non attiva");
  await run(c, "/mcp enable files");
  assert.ok(!(await run(c, "/mcp tools files")).includes("Non è attivo"));
});

test("/mcp disable toglie i tool da questa tab", async () => {
  const c = new Conversation("c6");
  await run(c, "/mcp enable files");
  assert.equal(await run(c, "/mcp disable files"), "Server `files` disattivato in questa tab.");
  assert.equal(c.mcpEnabled.size, 0);
  assert.equal(await run(c, "/mcp disable files"), "Il server `files` non era attivo in questa tab.");
});

test("/mcp reload rilegge la configurazione, toglie i server spariti e aggiorna gli altri", async () => {
  const c = new Conversation("c7");
  await run(c, "/mcp enable files");
  await run(c, "/mcp enable fileb");
  writeServers({ fileb: good });
  const out = await run(c, "/mcp reload");
  assert.match(out, /^Configurazione MCP riletta\./);
  assert.match(out, /- files: non più configurato, disattivato/);
  assert.deepEqual([...c.mcpEnabled.keys()], ["fileb"]);
  assert.match(await run(c, "/mcp"), /- `fileb` · progetto · ready · attivo \(6 tool\)/);

  writeServers({ fileb: good, rotto: {} });
  assert.match(await run(c, "/mcp reload"), /- Problema: \.mikrobo\/mcp\.json, server "rotto": manca command/);
});

test("/mcp: argomenti sbagliati danno l'uso", async () => {
  const c = new Conversation("c8");
  const usage = /Usa `\/mcp`, `\/mcp enable <server>`/;
  for (const input of ["/mcp enable", "/mcp enable a b", "/mcp foo", "/mcp reload extra", "/mcp tools"]) {
    assert.match(await run(c, input), usage, input);
  }
});

test("/rules: file di progetto e di sottocartella caricati, senza mostrare il contenuto", async () => {
  fs.writeFileSync(path.join(ws, "AGENTS.md"), "SEGRETO-DELLE-REGOLE");
  fs.mkdirSync(path.join(ws, "src"), { recursive: true });
  const nested = path.join(ws, "src", "MIKROBO.md");
  fs.writeFileSync(nested, "x");
  const c = new Conversation("c9");
  assert.match(await run(c, "/rules"), /- progetto · AGENTS\.md · 20 caratteri/);
  assert.ok(!(await run(c, "/rules")).includes("Regole di sottocartella"), "nulla ancora caricato");
  c.rulesSeen.add(nested);
  const out = await run(c, "/rules");
  assert.match(out, /Regole di sottocartella già caricate in questa conversazione:\n- src\/MIKROBO\.md/);
  assert.ok(!out.includes("SEGRETO-DELLE-REGOLE"), "mai il contenuto");
  fs.writeFileSync(path.join(ws, "MIKROBO.md"), "a".repeat(9000));
  assert.match(await run(c, "/rules"), /- progetto · MIKROBO\.md · \d+ caratteri \(troncato\)/);
});

test("/rules senza nessun file lo dice", { skip: ruleFileIn(ROOT_DIR, "x") !== null && "l'installazione ha un file di regole" }, async () => {
  fs.rmSync(path.join(ws, "AGENTS.md"), { force: true });
  fs.rmSync(path.join(ws, "MIKROBO.md"), { force: true });
  assert.match(await run(new Conversation("c10"), "/rules"), /^Nessun file di regole/);
});

test("/help documenta /mcp e /rules", async () => {
  const help = await run(new Conversation("c11"), "/help");
  assert.match(help, /`\/mcp \[enable\|disable\|tools\|reload\]`/);
  assert.match(help, /`\/rules`/);
  assert.match(help, /ogni chiamata chiede la tua approvazione/);
});

test("una nuova sessione nella tab riparte senza server MCP attivi", async () => {
  writeServers({ files: good });
  const c = new Conversation("c12");
  assert.match(await run(c, "/mcp enable files"), /attivato/);
  assert.equal(c.mcpEnabled.size, 1);
  resetSession(c, "c12-nuova", []);
  assert.equal(c.mcpEnabled.size, 0);
});
