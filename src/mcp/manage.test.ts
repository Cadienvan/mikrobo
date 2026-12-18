import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Conversation } from "../conversation.js";
import { loadMcpConfig, projectMcpFile, splitCommandLine, writeMcpServer } from "./config.js";
import { McpPlaces, addServer, parseAddArgs, removeServer } from "./manage.js";

const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-mcp-manage-")));
const places = (): McpPlaces & { reloads: number } => {
  const userFile = path.join(tempDir(), "config.json");
  const workspace = tempDir();
  const p = {
    userFile,
    workspace,
    reloads: 0,
    api: {
      scan: () => loadMcpConfig(userFile, workspace),
      tools: async () => [],
      call: async () => ({ content: [], isError: false }),
      reload: async () => void p.reloads++,
    },
  };
  return p;
};
const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf-8"));

test("splitCommandLine: spaces separate, quotes group, backslash escapes", () => {
  assert.deepEqual(splitCommandLine("  a b\tc  "), ["a", "b", "c"]);
  assert.deepEqual(splitCommandLine(`"a b" 'c d' e"f g"h ""`), ["a b", "c d", "ef gh", ""]);
  assert.deepEqual(splitCommandLine(`'it\\s' "say \\"hi\\"" a\\ b`), ["it\\s", 'say "hi"', "a b"]);
  assert.deepEqual(splitCommandLine(""), []);
  assert.throws(() => splitCommandLine(`a "b`), /unclosed " quote/);
});

test("parseAddArgs: options before the command, everything after it goes to the command", () => {
  assert.deepEqual(parseAddArgs(["files", "npx", "-y", "pkg", "--project", "-e", "X=1"]), {
    name: "files", scope: "user", command: "npx", args: ["-y", "pkg", "--project", "-e", "X=1"], env: {},
  });
  assert.deepEqual(parseAddArgs(["--project", "-e", "A=1=2", "files", "--env", "B=", "node", "s.js"]), {
    name: "files", scope: "project", command: "node", args: ["s.js"], env: { A: "1=2", B: "" },
  });
  assert.deepEqual((parseAddArgs(["--", "-odd", "-cmd", "x"]) as { command: string }).command, "-cmd");
  assert.throws(() => parseAddArgs(["files"]), /missing name or command/);
  assert.throws(() => parseAddArgs(["--bogus", "a", "b"]), /unknown option: --bogus/);
  assert.throws(() => parseAddArgs(["-e"]), /missing KEY=VALUE after -e/);
  assert.throws(() => parseAddArgs(["-e", "1X=secret", "a", "b"]), (err: Error) => /invalid env entry/.test(err.message) && !err.message.includes("secret"));
  assert.throws(() => parseAddArgs(["-e", "NOVALUE", "a", "b"]), /invalid env entry for "NOVALUE"/);
});

test("writeMcpServer keeps the other keys, refuses a broken file and creates it owner-only", () => {
  const file = path.join(tempDir(), "sub", "config.json");
  writeMcpServer(file, "a", { command: "x", args: [], env: {} });
  assert.deepEqual(read(file), { mcpServers: { a: { command: "x" } } });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fs.writeFileSync(file, JSON.stringify({ providers: { p: { apiKey: "k" } }, mcpServers: { a: { command: "x" } } }));
  writeMcpServer(file, "b", { command: "y", args: ["1"], env: { K: "v" } });
  assert.deepEqual(read(file), { providers: { p: { apiKey: "k" } }, mcpServers: { a: { command: "x" }, b: { command: "y", args: ["1"], env: { K: "v" } } } });
  writeMcpServer(file, "a", null);
  assert.deepEqual(Object.keys(read(file).mcpServers), ["b"]);
  assert.throws(() => writeMcpServer(file, "bad name", { command: "x" }), /invalid name/);
  fs.writeFileSync(file, "{ broken");
  assert.throws(() => writeMcpServer(file, "c", { command: "x" }), /not valid JSON/);
  assert.equal(fs.readFileSync(file, "utf-8"), "{ broken", "never overwritten");
  fs.writeFileSync(file, JSON.stringify({ mcpServers: [] }));
  assert.throws(() => writeMcpServer(file, "c", { command: "x" }), /mcpServers must be an object/);
});

test("addServer writes to the chosen file, reloads, never echoes env values and refuses duplicates", async () => {
  const p = places();
  const out = await addServer(p, { name: "files", scope: "user", command: "npx", args: ["-y", "pkg"], env: { TOKEN: "s3cret" } });
  assert.match(out, /Server `files` added to the user config\. Env: TOKEN\. It starts disabled: `\/mcp enable files`/);
  assert.ok(!out.includes("s3cret"));
  assert.equal(p.reloads, 1);
  assert.deepEqual(read(p.userFile).mcpServers.files, { command: "npx", args: ["-y", "pkg"], env: { TOKEN: "s3cret" } });
  await assert.rejects(addServer(p, { name: "files", scope: "user", command: "x" }), /already exists in the user config: remove it first/);
  await assert.rejects(addServer(p, { name: "other", scope: "user", command: "x", env: { "bad-key": "v" } }), /invalid env variable name: bad-key/);

  assert.match(await addServer(p, { name: "proj", scope: "project", command: "node" }), /added to \.mikrobo\/mcp\.json\./);
  assert.deepEqual(read(projectMcpFile(p.workspace)).mcpServers, { proj: { command: "node" } });
  assert.match(await addServer(p, { name: "proj", scope: "user", command: "node" }), /\.mikrobo\/mcp\.json defines `proj` too, and the project wins/);
});

test("removeServer finds the file, asks for a scope when both define it and refreshes the tab", async () => {
  const p = places();
  const c = new Conversation("m1");
  await addServer(p, { name: "a", scope: "user", command: "x" });
  await addServer(p, { name: "b", scope: "user", command: "x" });
  await addServer(p, { name: "b", scope: "project", command: "x" });
  c.mcpEnabled.set("a", []);
  assert.equal(await removeServer(p, c, "a"), "Server `a` removed from the user config.");
  assert.equal(c.mcpEnabled.has("a"), false, "no longer configured: disabled in the tab");
  await assert.rejects(removeServer(p, c, "a"), /MCP server not found: a/);
  await assert.rejects(removeServer(p, c, "b"), /in both the user config and \.mikrobo\/mcp\.json: add --user or --project/);
  await assert.rejects(removeServer(p, c, "a", "project"), /not found in \.mikrobo\/mcp\.json: a/);
  assert.equal(await removeServer(p, c, "b", "project"), "Server `b` removed from .mikrobo/mcp.json.");
  assert.equal(await removeServer(p, c, "b"), "Server `b` removed from the user config.");
  assert.deepEqual(read(p.userFile).mcpServers, {});
});

test("parseAddArgs: a URL makes a remote server, with headers and OAuth options", () => {
  assert.deepEqual(parseAddArgs(["linear", "https://mcp.example.com/mcp"]), {
    name: "linear", scope: "user", url: "https://mcp.example.com/mcp", headers: {}, oauth: {},
  });
  assert.deepEqual(
    parseAddArgs(["--project", "-H", "Authorization: Bearer abc:def", "--client-id", "cid", "--client-secret", "cs", "--scope", "read write", "gh", "https://x.example/mcp"]),
    { name: "gh", scope: "project", url: "https://x.example/mcp", headers: { Authorization: "Bearer abc:def" }, oauth: { clientId: "cid", clientSecret: "cs", scope: "read write" } },
  );
  assert.throws(() => parseAddArgs(["a", "https://x.example/mcp", "extra"]), /a URL takes no arguments/);
  assert.throws(() => parseAddArgs(["-e", "K=v", "a", "https://x.example/mcp"]), /a remote server takes -H/);
  assert.throws(() => parseAddArgs(["-H", "X: 1", "a", "npx"]), /are for a URL/);
  assert.throws(() => parseAddArgs(["-H", "no colon secret", "a", "https://x.example"]), (err: Error) => /invalid header/.test(err.message) && !err.message.includes("secret"));
});

test("addServer and removeServer with a URL: header values never echoed, the login forgotten on removal", async () => {
  const p = places();
  const forgotten: string[] = [];
  p.api.forgetLogin = (url) => void forgotten.push(url);
  const out = await addServer(p, { name: "remote", scope: "user", url: "https://mcp.example.com/mcp", headers: {}, oauth: {} });
  assert.match(out, /added to the user config\. It starts disabled: `\/mcp enable remote` to use it in this tab\. If it asks for a login, you get a link/);
  assert.deepEqual(read(p.userFile).mcpServers.remote, { type: "http", url: "https://mcp.example.com/mcp" });
  const withHeader = await addServer(p, { name: "keyed", scope: "user", url: "https://k.example.com/mcp", headers: { "X-Api-Key": "s3cret" } });
  assert.match(withHeader, /Headers: X-Api-Key\./);
  assert.ok(!withHeader.includes("s3cret"));
  await assert.rejects(addServer(p, { name: "bad", scope: "user", url: "http://example.com/mcp" }), /must be https/);

  await removeServer(p, new Conversation("m2"), "remote");
  assert.deepEqual(forgotten, ["https://mcp.example.com/mcp"]);
});
