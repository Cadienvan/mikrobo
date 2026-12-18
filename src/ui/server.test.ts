import { test, after } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fakeServer, json } from "../providers/fake-server.js";

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-ui-")));
process.env.MIKROBO_HOME = home;
process.env.UI_PORT = String(41000 + Math.floor(Math.random() * 2000));
process.chdir(home);
const ollama = await fakeServer((seen, res) => json(res, seen.url === "/api/tags" ? { models: [{ name: "gemma3", capabilities: ["tools"] }] } : {}));
fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ providers: { ollama: { type: "ollama", baseUrl: ollama.url } } }));

const { startUi } = await import("./server.js");
const { openConversation } = await import("../lifecycle.js");
openConversation();
const ui = await startUi();
after(async () => {
  await ui.close();
  await ollama.close();
});

const { origin, searchParams } = new URL(ui.url);
const token = searchParams.get("token")!;
const call = async (pathname: string, body?: unknown, headers: Record<string, string> = { "x-mikrobo-token": token }) => {
  const res = await fetch(origin + pathname, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text() };
};
const stateOf = async () => {
  const res = await fetch(`${origin}/api/stream`, { headers: { "x-mikrobo-token": token } });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  while (!text.includes('"type":"state"')) text += (await reader.read()).value ?? "";
  await reader.cancel();
  return JSON.parse(text.split("\n").find((l) => l.includes('"type":"state"'))!);
};

test("the setup endpoints need the token like every other", async () => {
  assert.equal((await call("/api/setup", undefined, {})).status, 403);
  assert.equal((await call("/api/providers", { id: "x", type: "ollama" }, { "content-type": "application/json" })).status, 403);
});

test("before the first setup the page is told one is needed, and what could be used", async () => {
  assert.equal((await stateOf()).setupNeeded, true);
  const { status, body } = await call("/api/setup");
  assert.equal(status, 200);
  assert.deepEqual([body.needed, body.types, body.suggested], [true, ["ollama", "openai", "anthropic"], "ollama/gemma3"]);
  assert.deepEqual(body.models.map((m: { name: string }) => m.name), ["ollama/gemma3"]);
});

test("choosing the medium tier ends the setup and the tab follows it", async () => {
  const { status, body } = await call("/api/config", { target: "medium", model: "gemma3" });
  assert.equal(status, 200);
  assert.equal(body.tiers.medium.model, "ollama/gemma3");
  assert.deepEqual(body.effective.high, { model: "ollama/gemma3", effort: null }, "high is not set: it gives medium");
  assert.deepEqual(body.issues, {});
  const state = await stateOf();
  assert.equal(state.setupNeeded, false);
  assert.equal(state.tabs[0].model, "ollama/gemma3");
  assert.equal((await call("/api/setup")).body.needed, false);
});

test("a provider is added from the page, with its key kept in the file and never sent back", async () => {
  const { status, body } = await call("/api/providers", { id: "box", type: "ollama", baseUrl: ollama.url, apiKey: "sk-TOP-SECRET" });
  assert.equal(status, 200);
  assert.deepEqual(body.providers.map((p: { id: string }) => p.id), ["ollama", "box"]);
  assert.equal(body.providers[1].key, "saved");
  assert.doesNotMatch(JSON.stringify(body), /TOP-SECRET/);
  const file = path.join(home, "config.json");
  assert.match(fs.readFileSync(file, "utf-8"), /sk-TOP-SECRET/);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.doesNotMatch(JSON.stringify((await call("/api/config")).body), /TOP-SECRET/);
});

test("a provider that is wrong or in use is refused with the reason", async () => {
  assert.deepEqual((await call("/api/providers", { id: "Bad Name", type: "ollama" })).body.error.slice(0, 21), "Invalid provider name");
  assert.equal((await call("/api/providers", { type: "ollama" })).status, 400);
  const used = await call("/api/providers", { id: "ollama", remove: true });
  assert.equal(used.status, 400);
  assert.match(used.body.error, /medium tier uses a model from ollama/);
  assert.equal((await call("/api/providers", { id: "box", remove: true })).status, 200);
});

test("the suggestions for the \"/\" menu list the commands and the skills, and need the token", async () => {
  assert.equal((await call("/api/suggestions", undefined, {})).status, 403);
  const dir = path.join(home, ".mikrobo", "skills", "from-the-page");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), '---\nname: from-the-page\ndescription: "a test skill"\n---\n\nDo it.\n');
  const { status, body } = await call("/api/suggestions");
  assert.equal(status, 200);
  assert.ok(body.some((s: { name: string; kind: string }) => s.name === "setup" && s.kind === "command"));
  assert.deepEqual(body.find((s: { name: string }) => s.name === "from-the-page"), { name: "from-the-page", description: "a test skill", kind: "skill" });
});

test("the MCP endpoints add, enable and remove a server, showing only the names of env variables", async () => {
  const tab = (await stateOf()).tabs[0].id;
  const server = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "mcp", "test-server.js");
  assert.equal((await call(`/api/mcp?tab=${tab}`, undefined, {})).status, 403);
  const added = await call(`/api/mcp?tab=${tab}`, { action: "add", name: "srv", command: process.execPath, args: [server], env: { KEY: "hidden-value" } });
  assert.equal(added.status, 200);
  assert.match(added.body.message, /`srv` added to the user config/);
  const row = added.body.servers.find((s: any) => s.name === "srv");
  assert.deepEqual([row.source, row.command, row.args, row.envKeys, row.status, row.enabled], ["user", process.execPath, [server], ["KEY"], "off", false]);
  assert.ok(!JSON.stringify(added.body).includes("hidden-value"));

  const enabled = await call(`/api/mcp?tab=${tab}`, { action: "enable", name: "srv" });
  assert.deepEqual([enabled.body.servers[0].status, enabled.body.servers[0].enabled, enabled.body.servers[0].tools], ["ready", true, 6]);
  const disabled = await call(`/api/mcp?tab=${tab}`, { action: "disable", name: "srv" });
  assert.equal(disabled.body.servers[0].enabled, false);

  assert.match((await call(`/api/mcp?tab=${tab}`, { action: "add", name: "srv", command: "x" })).body.error, /already exists/);
  assert.equal((await call(`/api/mcp?tab=${tab}`, { action: "add", name: "x", command: "x", args: "nope" })).body.error, "args must be a list of strings");
  assert.equal((await call(`/api/mcp?tab=${tab}`, { action: "zap", name: "x" })).body.error, "invalid action");
  assert.equal((await call(`/api/mcp?tab=${tab}`, { action: "remove", name: "srv", scope: "elsewhere" })).body.error, "invalid scope");
  const removed = await call(`/api/mcp?tab=${tab}`, { action: "remove", name: "srv" });
  assert.deepEqual(removed.body.servers, []);
  const { mcp } = await import("../mcp/default.js");
  await mcp.closeAll();
});

test("a remote MCP server: enable gives a login link, the browser comes back to /oauth/callback and the tab gets its tools", async () => {
  const { startOAuthServer } = await import("../mcp/oauth-test-server.js");
  const fake = await startOAuthServer();
  try {
    const tab = (await stateOf()).tabs[0].id;
    const added = await call(`/api/mcp?tab=${tab}`, { action: "add", name: "remote", url: fake.url, oauth: { scope: " " } });
    assert.equal(added.status, 200, JSON.stringify(added.body));
    const row = () => added.body.servers.find((s: any) => s.name === "remote");
    assert.deepEqual([row().url, row().headerKeys, row().loggedIn, row().command], [fake.url, [], false, undefined]);

    const enabled = await call(`/api/mcp?tab=${tab}`, { action: "enable", name: "remote" });
    assert.equal(enabled.status, 200);
    assert.match(enabled.body.message, /needs a login/);
    const waiting = enabled.body.servers.find((s: any) => s.name === "remote");
    assert.deepEqual([waiting.status, waiting.enabled], ["login", false]);
    const auth = new URL(waiting.authUrl);
    assert.equal(auth.searchParams.get("redirect_uri"), `http://127.0.0.1:${new URL(origin).port}/oauth/callback`);

    // A forged or failed return is refused, and its text is escaped.
    const forged = await fetch(`http://127.0.0.1:${new URL(origin).port}/oauth/callback?state=forged&code=x`);
    assert.equal(forged.status, 400);
    assert.match(await forged.text(), /unknown or expired login/);
    const denied = await fetch(`http://127.0.0.1:${new URL(origin).port}/oauth/callback?error=access_denied&error_description=%3Cscript%3E`);
    assert.equal(denied.status, 400);
    const deniedText = await denied.text();
    assert.ok(deniedText.includes("&lt;script&gt;") && !deniedText.includes("<script>"));

    // The browser: sign in, follow the redirect back. No page token on the way back.
    const back = (await fetch(waiting.authUrl, { redirect: "manual" })).headers.get("location")!;
    const done = await fetch(back);
    assert.equal(done.status, 200);
    assert.match(await done.text(), /Signed in to remote.*1 tools are enabled in the tab/s);

    const after = (await call(`/api/mcp?tab=${tab}`)).body.servers.find((s: any) => s.name === "remote");
    assert.deepEqual([after.status, after.enabled, after.loggedIn, after.tools], ["ready", true, true, 1]);
    assert.ok(!JSON.stringify(after).includes("at-"), "tokens never reach the page");
    assert.ok(fs.existsSync(path.join(home, "mcp-auth.json")));

    const out = await call(`/api/mcp?tab=${tab}`, { action: "logout", name: "remote" });
    assert.equal(out.body.message, "Logged out of remote.");
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, "mcp-auth.json"), "utf-8")), {});
    await call(`/api/mcp?tab=${tab}`, { action: "remove", name: "remote" });
  } finally {
    const { mcp } = await import("../mcp/default.js");
    await mcp.closeAll();
    await fake.close();
  }
});

test("analytics marks which folder is this one: only its sessions can be opened from the page", async () => {
  const { analytics } = await import("../analytics/store.js");
  analytics().recordCall({ session: "here-s", workspace: process.cwd(), agent: "main", model: "m", input: 1, output: 1 });
  analytics().recordCall({ session: "there-s", workspace: "/some/other/folder", agent: "main", model: "m", input: 1, output: 1 });
  const { body } = await call("/api/analytics");
  const here = Object.fromEntries(body.folders.map((f: any) => [f.workspace, f.here]));
  assert.equal(here[process.cwd()], true);
  assert.equal(here["/some/other/folder"], false);
});

test("a session no tab shows can be archived or deleted; the one a tab shows is refused", async () => {
  const { newSession, sessionFile } = await import("../agents/sessions.js");
  const { WORKSPACE } = await import("../tools/files/paths.js");
  const say = (id: string) => fs.appendFileSync(sessionFile(id), JSON.stringify({ ts: new Date().toISOString(), agent: "main", kind: "user", text: "hi" }) + "\n");
  const archived = newSession(WORKSPACE);
  const deleted = newSession(WORKSPACE);
  say(archived);
  say(deleted);
  const listed = async () => (await call("/api/sessions")).body.sessions.map((s: { id: string }) => s.id);
  assert.ok((await listed()).includes(archived));

  assert.deepEqual((await call("/api/sessions/archive", { id: archived })).body, { ok: true });
  assert.deepEqual((await call("/api/sessions/delete", { id: deleted })).body, { ok: true });
  assert.ok(!(await listed()).includes(archived));
  assert.ok(!(await listed()).includes(deleted));
  assert.ok(fs.existsSync(sessionFile(archived)) && !fs.existsSync(sessionFile(deleted)));

  const open = (await stateOf()).tabs[0].session;
  assert.equal((await call("/api/sessions/delete", { id: open })).status, 409);
  assert.ok(fs.existsSync(sessionFile(open)));
  assert.equal((await call("/api/sessions/archive", { id: "x" }, {})).status, 403);
});
