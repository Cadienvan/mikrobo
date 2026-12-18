import { after, test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Conversation } from "../conversation.js";

// The workspace is fixed when paths.ts is imported: change directory before loading the commands.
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
const { CONFIG_FILE, USER_DIR } = await import("../user-dir.js");
const { ruleFileIn } = await import("../rules/rules.js");
const { resetSession } = await import("../lifecycle.js");

after(() => mcp.closeAll());

const run = async (conversation: Conversation, input: string) => (await runCommand(input, { conversation }))!;
// Servers in the user folder of the machine running the tests must not skew the expectations.
const installHasServers = loadMcpConfig(CONFIG_FILE, ws).servers.some((s) => s.source === "user");

test("/mcp with no servers explains where to configure them", { skip: installHasServers && "the user config already has MCP servers" }, async () => {
  assert.match(await run(new Conversation("c0"), "/mcp"), /No MCP servers configured.*mcpServers.*\.mikrobo\/mcp\.json/s);
});

test("/mcp lists servers with source and status, and the configuration problems", async () => {
  writeServers({ files: good, fileb: good, bad: { command: "/does/not/exist/ever" }, broken: { args: [] } });
  const out = await run(new Conversation("c1"), "/mcp");
  assert.match(out, /- `files` · project · off · not enabled/);
  assert.match(out, /- `bad` · project · off · not enabled/);
  assert.match(out, /Problems:\n- \.mikrobo\/mcp\.json, server "broken": missing command/);
  assert.ok(!out.includes("`broken` ·"), "an invalid server is not listed");
});

test("/mcp enable starts the server and enables it only in this tab", async () => {
  const a = new Conversation("c2a");
  const b = new Conversation("c2b");
  assert.match(await run(a, "/mcp enable files"), /Server `files` enabled in this tab: 6 tools\. Every call asks for your approval\./);
  assert.deepEqual([...a.mcpEnabled.keys()], ["files"]);
  assert.deepEqual([...b.mcpEnabled.keys()], []);
  assert.match(await run(a, "/mcp"), /- `files` · project · ready · enabled \(6 tools\)/);
  assert.match(await run(b, "/mcp"), /- `files` · project · ready · not enabled/, "the process is shared, enabling is not");
});

test("/mcp accepts a unique prefix and rejects an ambiguous or unknown one", async () => {
  const c = new Conversation("c3");
  assert.match(await run(c, "/mcp enable fileb"), /`fileb` enabled/);
  assert.match(await run(c, "/mcp enable ba"), /Error in \/mcp: MCP server "bad" not started/, "prefix of a single server");
  assert.match(await run(c, "/mcp enable file"), /Error in \/mcp: Ambiguous name: file \(fileb, files\)/);
  assert.match(await run(c, "/mcp enable zzz"), /Error in \/mcp: MCP server not configured: zzz/);
});

test("/mcp enable on a server that fails to start errors, does not enable it and shows it in error", async () => {
  const c = new Conversation("c4");
  assert.match(await run(c, "/mcp enable bad"), /Error in \/mcp: MCP server "bad" not started.*ENOENT/s);
  assert.equal(c.mcpEnabled.has("bad"), false);
  assert.match(await run(c, "/mcp"), /- `bad` · project · error: .*not started.* · not enabled/);
});

test("/mcp tools lists the tools even without enabling, and says so", async () => {
  const c = new Conversation("c5");
  const out = await run(c, "/mcp tools files");
  assert.match(out, /^Tools of `files`:\n- `echo` — Repeats the text\n/);
  assert.match(out, /- `pid` — Process pid/);
  assert.match(out, /Not enabled in this tab: `\/mcp enable files`/);
  assert.equal(c.mcpEnabled.size, 0, "listing does not enable");
  await run(c, "/mcp enable files");
  assert.ok(!(await run(c, "/mcp tools files")).includes("Not enabled"));
});

test("/mcp disable removes the tools from this tab", async () => {
  const c = new Conversation("c6");
  await run(c, "/mcp enable files");
  assert.equal(await run(c, "/mcp disable files"), "Server `files` disabled in this tab.");
  assert.equal(c.mcpEnabled.size, 0);
  assert.equal(await run(c, "/mcp disable files"), "Server `files` was not enabled in this tab.");
});

test("/mcp reload rereads the configuration, drops vanished servers and refreshes the others", async () => {
  const c = new Conversation("c7");
  await run(c, "/mcp enable files");
  await run(c, "/mcp enable fileb");
  writeServers({ fileb: good });
  const out = await run(c, "/mcp reload");
  assert.match(out, /^MCP configuration reloaded\./);
  assert.match(out, /- files: no longer configured, disabled/);
  assert.deepEqual([...c.mcpEnabled.keys()], ["fileb"]);
  assert.match(await run(c, "/mcp"), /- `fileb` · project · ready · enabled \(6 tools\)/);

  writeServers({ fileb: good, broken: {} });
  assert.match(await run(c, "/mcp reload"), /- Problem: \.mikrobo\/mcp\.json, server "broken": missing command/);
});

test("/mcp: wrong arguments print the usage", async () => {
  const c = new Conversation("c8");
  const usage = /Use `\/mcp`, `\/mcp add \[--project\]/;
  for (const input of ["/mcp enable", "/mcp enable a b", "/mcp foo", "/mcp reload extra", "/mcp tools", "/mcp remove", "/mcp remove a --both", "/mcp remove a --user --project"]) {
    assert.match(await run(c, input), usage, input);
  }
});

test("/rules: project and loaded subfolder files, without showing the content", async () => {
  fs.writeFileSync(path.join(ws, "AGENTS.md"), "SECRETS-OF-THE-RULES");
  fs.mkdirSync(path.join(ws, "src"), { recursive: true });
  const nested = path.join(ws, "src", "MIKROBO.md");
  fs.writeFileSync(nested, "x");
  const c = new Conversation("c9");
  assert.match(await run(c, "/rules"), /- project · AGENTS\.md · 20 characters/);
  assert.ok(!(await run(c, "/rules")).includes("Subfolder rules"), "nothing loaded yet");
  c.rulesSeen.add(nested);
  const out = await run(c, "/rules");
  assert.match(out, /Subfolder rules already loaded in this conversation:\n- src\/MIKROBO\.md/);
  assert.ok(!out.includes("SECRETS-OF-THE-RULES"), "never the content");
  fs.writeFileSync(path.join(ws, "MIKROBO.md"), "a".repeat(9000));
  assert.match(await run(c, "/rules"), /- project · MIKROBO\.md · \d+ characters \(truncated\)/);
});

test("/rules with no files says so", { skip: ruleFileIn(USER_DIR, "x") !== null && "the user folder has a rule file" }, async () => {
  fs.rmSync(path.join(ws, "AGENTS.md"), { force: true });
  fs.rmSync(path.join(ws, "MIKROBO.md"), { force: true });
  assert.match(await run(new Conversation("c10"), "/rules"), /^No rule files/);
});

test("/help documents /mcp and /rules", async () => {
  const help = await run(new Conversation("c11"), "/help");
  assert.match(help, /`\/mcp \[add\|remove\|enable\|disable\|tools\|logout\|reload\]`/);
  assert.match(help, /`\/mcp add \[--project\] \[-e KEY=VALUE\]\.\.\. <name> <command> \[args\.\.\.\]`/);
  assert.match(help, /`\/rules`/);
  assert.match(help, /every call asks for your approval/);
});

test("a new session in the tab starts with no MCP servers enabled", async () => {
  writeServers({ files: good });
  const c = new Conversation("c12");
  assert.match(await run(c, "/mcp enable files"), /enabled/);
  assert.equal(c.mcpEnabled.size, 1);
  resetSession(c, "c12-new", []);
  assert.equal(c.mcpEnabled.size, 0);
});

test("/mcp add saves a server that can then be enabled, and /mcp remove takes it away", async () => {
  writeServers({});
  const c = new Conversation("c13");
  const out = await run(c, `/mcp add -e TOKEN="a secret" added ${JSON.stringify(process.execPath)} ${JSON.stringify(SERVER)}`);
  assert.match(out, /^Server `added` added to the user config\. Env: TOKEN\./);
  assert.ok(!out.includes("a secret"));
  assert.deepEqual(JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8")).mcpServers.added, { command: process.execPath, args: [SERVER], env: { TOKEN: "a secret" } });
  assert.match(await run(c, "/mcp enable added"), /Server `added` enabled in this tab: 6 tools/);
  assert.match(await run(c, "/mcp add added x"), /Error in \/mcp: Server `added` already exists in the user config/);
  assert.equal(await run(c, "/mcp remove added"), "Server `added` removed from the user config.");
  assert.equal(c.mcpEnabled.has("added"), false);
  assert.match(await run(c, "/mcp add onlyname"), /Error in \/mcp: missing name or command\. Use `\/mcp add/);
  assert.match(await run(c, `/mcp add a "b`), /Error in \/mcp: unclosed " quote/);
  assert.match(await run(c, "/mcp add"), /^Use `\/mcp add/);
});

test("/mcp add never reaches the session: it runs as an ephemeral command, the others do not", async () => {
  const { runEphemeral } = await import("./index.js");
  const c = new Conversation("c14");
  const reply = await runEphemeral("/mcp add -e K=hidden eph node x.js", { conversation: c });
  assert.equal(reply?.failed, false);
  assert.match(reply!.notice, /`eph` added/);
  assert.equal(await runEphemeral("/mcp", { conversation: c }), null);
  assert.equal(await runEphemeral("/mcp remove eph", { conversation: c }), null);
  await run(c, "/mcp remove eph");
});
