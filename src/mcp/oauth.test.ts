import { after, test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Conversation } from "../conversation.js";
import { McpLoginRequired, McpManager } from "./client.js";
import type { McpHttpDef } from "./config.js";
import { startOAuthServer } from "./oauth-test-server.js";
import { completeLogin, enableServer } from "./tools.js";

const fake = await startOAuthServer();
const managers: McpManager[] = [];
after(async () => {
  await Promise.all(managers.map((m) => m.closeAll()));
  await fake.close();
});

const REDIRECT = "http://127.0.0.1:4242/oauth/callback";
const tempFile = () => path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-oauth-"))), "mcp-auth.json");

function manager(authFile = tempFile(), redirect: string | null = REDIRECT, def: Partial<McpHttpDef> = {}) {
  const server: McpHttpDef = { name: "r", source: "user", url: fake.url, headers: {}, oauth: {}, ...def };
  const m = new McpManager({ load: () => ({ servers: [server], problems: [] }), authFile, redirectUrl: () => redirect ?? undefined });
  managers.push(m);
  return { m, authFile };
}

// What the browser does: open the link, sign in (the fake needs no user), follow the redirect back to MIKROBO.
async function signIn(authUrl: string, redirect = REDIRECT): Promise<{ state: string; code: string }> {
  const res = await fetch(authUrl, { redirect: "manual" });
  assert.equal(res.status, 302, `authorize failed: ${await res.text()}`);
  const back = new URL(res.headers.get("location")!);
  assert.equal(`${back.origin}${back.pathname}`, redirect);
  return { state: back.searchParams.get("state")!, code: back.searchParams.get("code")! };
}

async function loginRequired(promise: Promise<unknown>): Promise<McpLoginRequired> {
  try {
    await promise;
  } catch (err) {
    assert.ok(err instanceof McpLoginRequired, `expected a login request, got: ${err}`);
    return err;
  }
  assert.fail("expected a login request");
}

async function loggedIn() {
  const { m, authFile } = manager();
  const login = await loginRequired(m.tools("r"));
  const { state, code } = await signIn(login.authUrl);
  assert.equal(await m.finishLogin(state, code), "r");
  return { m, authFile };
}

test("first use: a login link, the same one if asked again, then tokens kept owner-only and tools ready", async () => {
  const registrations = fake.stats.registrations;
  const { m, authFile } = manager();
  const login = await loginRequired(m.tools("r"));
  assert.equal(login.server, "r");
  assert.match(login.message, /needs a login: open http:\/\/127\.0\.0\.1:\d+\/authorize\?/);
  const auth = new URL(login.authUrl);
  assert.equal(auth.searchParams.get("redirect_uri"), REDIRECT);
  assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
  assert.ok(auth.searchParams.get("state"));
  assert.deepEqual(m.info("r"), { status: "login", authUrl: login.authUrl });
  assert.equal(fake.stats.registrations, registrations + 1, "registered itself with the authorization server");

  const again = await loginRequired(m.tools("r"));
  assert.equal(again.authUrl, login.authUrl, "a link already given stays valid");
  assert.equal(fake.stats.registrations, registrations + 1);

  const { state, code } = await signIn(login.authUrl);
  assert.equal(await m.finishLogin(state, code), "r");
  assert.deepEqual((await m.tools("r")).map((t) => t.name), ["whoami"]);
  assert.equal(m.info("r").status, "ready");
  assert.equal(((await m.call("r", "whoami", {})).content[0] as { text: string }).text, "you are the test user");

  assert.equal(fs.statSync(authFile).mode & 0o777, 0o600);
  const saved = JSON.parse(fs.readFileSync(authFile, "utf-8"))[fake.url];
  assert.match(saved.tokens.access_token, /^at-/);
  assert.match(saved.client.client_id, /^client-/);
  assert.equal(saved.redirectUrl, REDIRECT);
  assert.equal(m.loggedIn(fake.url), true);
  await assert.rejects(m.finishLogin(state, code), /unknown or expired login/, "a state is used once");
});

test("a restart reuses the saved tokens: no login, no new registration", async () => {
  const { authFile } = await loggedIn();
  const registrations = fake.stats.registrations;
  const { m } = manager(authFile);
  assert.deepEqual((await m.tools("r")).map((t) => t.name), ["whoami"]);
  assert.equal(fake.stats.registrations, registrations);
});

test("an expired access token is renewed with the refresh token, without the user", async () => {
  const { m } = await loggedIn();
  await m.tools("r");
  const refreshes = fake.stats.refreshGrants;
  fake.expireAccessTokens();
  assert.equal(((await m.call("r", "whoami", {})).content[0] as { text: string }).text, "you are the test user");
  assert.equal(fake.stats.refreshGrants, refreshes + 1);
});

test("revoked tokens: the call asks for a login again, and after it the server works", async () => {
  const { m } = await loggedIn();
  await m.tools("r");
  fake.revokeAll();
  const login = await loginRequired(m.call("r", "whoami", {}));
  assert.equal(m.info("r").status, "login");
  const { state, code } = await signIn(login.authUrl);
  await m.finishLogin(state, code);
  assert.equal(((await m.call("r", "whoami", {})).content[0] as { text: string }).text, "you are the test user");
});

test("an unknown state is refused and changes nothing", async () => {
  const { m } = manager();
  await loginRequired(m.tools("r"));
  await assert.rejects(m.finishLogin("forged", "code-x"), /unknown or expired login/);
  assert.equal(m.info("r").status, "login");
});

test("without the page there is nowhere to come back to: a clear error, no link", async () => {
  const { m } = manager(tempFile(), null);
  await assert.rejects(m.tools("r"), /needs a login, but the page is not running/);
  assert.equal(m.info("r").status, "error");
});

test("a static header token needs no OAuth: nothing is registered, nothing saved", async () => {
  const { m } = await loggedIn();
  await m.tools("r");
  const token = JSON.parse(fs.readFileSync(m.auth!.file, "utf-8"))[fake.url].tokens.access_token;
  const registrations = fake.stats.registrations;
  const file = tempFile();
  const { m: keyed } = manager(file, REDIRECT, { headers: { Authorization: `Bearer ${token}` } });
  assert.deepEqual((await keyed.tools("r")).map((t) => t.name), ["whoami"]);
  assert.equal(fake.stats.registrations, registrations);
  assert.equal(fs.existsSync(file), false);
});

test("the page started on another port: MIKROBO registers again for the new redirect", async () => {
  const { authFile } = await loggedIn();
  const other = "http://127.0.0.1:4243/oauth/callback";
  fake.revokeAll();
  const registrations = fake.stats.registrations;
  const { m } = manager(authFile, other);
  const login = await loginRequired(m.tools("r"));
  assert.equal(new URL(login.authUrl).searchParams.get("redirect_uri"), other);
  assert.equal(fake.stats.registrations, registrations + 1);
  const { state, code } = await signIn(login.authUrl, other);
  await m.finishLogin(state, code);
  assert.equal((await m.tools("r")).length, 1);
});

test("logout forgets tokens and registration; the next use asks for a login", async () => {
  const { m, authFile } = await loggedIn();
  await m.tools("r");
  assert.equal(await m.logout("r"), true);
  assert.equal(m.loggedIn(fake.url), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(authFile, "utf-8")), {});
  await loginRequired(m.tools("r"));
  assert.equal(m.loggedIn(fake.url), false);
});

test("completeLogin enables the server in the tabs that were waiting for it, not in the others", async () => {
  const { m } = manager();
  const waiting = new Conversation("oauth-1");
  const closed = new Conversation("oauth-2");
  const other = new Conversation("oauth-3");
  const login = await loginRequired(enableServer(waiting, m, "r"));
  await loginRequired(enableServer(closed, m, "r"));
  closed.closed = true;
  const { state, code } = await signIn(login.authUrl);
  assert.deepEqual(await completeLogin(m, state, code), { server: "r", tools: 1, tabs: 1 });
  assert.deepEqual(waiting.mcpEnabled.get("r")?.map((t) => t.name), ["whoami"]);
  assert.equal(closed.mcpEnabled.has("r"), false);
  assert.equal(other.mcpEnabled.has("r"), false);
});
