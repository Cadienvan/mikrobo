import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, setTierConfig } from "../config.js";
import { MAX_SERVER_NAME, McpStdioDef, loadMcpConfig, projectMcpFile } from "./config.js";

const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-mcp-")));
const put = (file: string, content: unknown): string => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
  return file;
};
const setup = (user?: unknown, project?: unknown) => {
  const root = tempDir();
  const ws = tempDir();
  const userFile = path.join(root, "mikrobo.config.json");
  if (user !== undefined) put(userFile, user);
  if (project !== undefined) put(projectMcpFile(ws), project);
  return { userFile, ws };
};
const names = (scan: { servers: { name: string }[] }) => scan.servers.map((s) => s.name);

test("no file: no servers and no problems", () => {
  const { userFile, ws } = setup();
  assert.deepEqual(loadMcpConfig(userFile, ws), { servers: [], problems: [] });
});

test("a valid entry: defaults for args and env, command trimmed", () => {
  const { userFile, ws } = setup({ mcpServers: { files: { command: "  npx  " } } });
  const scan = loadMcpConfig(userFile, ws);
  assert.deepEqual(scan.servers, [{ name: "files", source: "user", command: "npx", args: [], env: {} }]);
  assert.deepEqual(scan.problems, []);
});

test("args and env are read; type stdio is allowed", () => {
  const { userFile, ws } = setup(undefined, { mcpServers: { s: { type: "stdio", command: "x", args: ["-y", "pkg"], env: { K: "v" } } } });
  const [server] = loadMcpConfig(userFile, ws).servers as McpStdioDef[];
  assert.deepEqual([server.source, server.args, server.env], ["project", ["-y", "pkg"], { K: "v" }]);
});

test("remote servers: url, headers and oauth are read; http on localhost is allowed", () => {
  const { userFile, ws } = setup(undefined, {
    mcpServers: {
      linear: { url: "https://mcp.example.com/mcp" },
      local: { type: "http", url: "http://127.0.0.1:9000/mcp", headers: { Authorization: "Bearer x" }, oauth: { clientId: "c", scope: "read" } },
    },
  });
  const scan = loadMcpConfig(userFile, ws);
  assert.deepEqual(scan.problems, []);
  assert.deepEqual(scan.servers, [
    { name: "linear", source: "project", url: "https://mcp.example.com/mcp", headers: {}, oauth: {} },
    { name: "local", source: "project", url: "http://127.0.0.1:9000/mcp", headers: { Authorization: "Bearer x" }, oauth: { clientId: "c", scope: "read" } },
  ]);
});

test("user and project merge: the project wins by name, the rest stays", () => {
  const { userFile, ws } = setup(
    { mcpServers: { a: { command: "from-user" }, b: { command: "user-only" } } },
    { mcpServers: { a: { command: "from-project" }, c: { command: "project-only" } } },
  );
  const scan = loadMcpConfig(userFile, ws);
  assert.deepEqual((scan.servers as McpStdioDef[]).map((s) => [s.name, s.command, s.source]), [
    ["a", "from-project", "project"],
    ["b", "user-only", "user"],
    ["c", "project-only", "project"],
  ]);
});

test("an invalid project entry shadows the user entry with the same name", () => {
  const { userFile, ws } = setup({ mcpServers: { a: { command: "x" }, b: { command: "y" } } }, { mcpServers: { a: { command: 5 } } });
  const scan = loadMcpConfig(userFile, ws);
  assert.deepEqual(names(scan), ["b"]);
  assert.equal(scan.problems.length, 1);
  assert.match(scan.problems[0], /\.mikrobo\/mcp\.json, server "a": missing command/);
});

test("validation errors are per entry and do not stop the others", () => {
  const { userFile, ws } = setup({
    mcpServers: {
      ok: { command: "x" },
      noCommand: {},
      empty: { command: "   " },
      argsNotList: { command: "x", args: "-y" },
      argsNotStrings: { command: "x", args: ["a", 1] },
      envNotObject: { command: "x", env: ["a"] },
      envNotStrings: { command: "x", env: { K: 1 } },
      remote: { url: "https://example.com/mcp" },
      http: { type: "http", command: "x" },
      ws: { type: "websocket", command: "x" },
      sse: { type: "sse", url: "https://example.com/sse" },
      plainHttp: { url: "http://example.com/mcp" },
      userInUrl: { url: "https://me:pw@example.com/mcp" },
      badHeaders: { url: "https://example.com/mcp", headers: { "Bad Name": "x" } },
      badOauth: { url: "https://example.com/mcp", oauth: { clientSecret: "s" } },
      bothKinds: { url: "https://example.com/mcp", command: "x" },
      notObject: "x",
    },
  });
  const scan = loadMcpConfig(userFile, ws);
  assert.deepEqual(names(scan), ["ok", "remote"]);
  const text = scan.problems.join("\n");
  for (const fragment of [
    "missing command", "args must be", "env must be", 'transport "websocket" not supported', "SSE transport is not supported",
    "must be https", "must not contain credentials", "headers must be", "clientSecret needs oauth.clientId", "not both", "must be an object",
  ]) {
    assert.ok(text.includes(fragment), fragment);
  }
  assert.ok(!text.includes("me:pw"));
  assert.equal(scan.problems.length, 15);
});

test("invalid names: __, spaces, empty, too long; single - and _ allowed", () => {
  const { userFile, ws } = setup({
    mcpServers: {
      "a__b": { command: "x" },
      "a b": { command: "x" },
      "": { command: "x" },
      ["n".repeat(MAX_SERVER_NAME + 1)]: { command: "x" },
      "-a": { command: "x" },
      "my-server_2": { command: "x" },
      [`${"n".repeat(MAX_SERVER_NAME)}`]: { command: "x" },
    },
  });
  const scan = loadMcpConfig(userFile, ws);
  assert.deepEqual(names(scan), ["my-server_2", "n".repeat(MAX_SERVER_NAME)].sort((a, b) => a.localeCompare(b)));
  assert.equal(scan.problems.length, 5);
  assert.ok(scan.problems.every((p) => p.includes("invalid name")));
});

test("invalid or unreadable JSON: one problem per file, no exception", () => {
  const { userFile, ws } = setup("{ not json", "[1,2");
  const scan = loadMcpConfig(userFile, ws);
  assert.deepEqual(scan.servers, []);
  assert.equal(scan.problems.length, 2);
  assert.match(scan.problems[0], /mikrobo\.config\.json: not valid JSON/);
  assert.match(scan.problems[1], /\.mikrobo\/mcp\.json: not valid JSON/);

  const dir = setup();
  fs.mkdirSync(projectMcpFile(dir.ws), { recursive: true }); // a directory instead of the file
  assert.match(loadMcpConfig(dir.userFile, dir.ws).problems[0], /unreadable file/);
});

test("mcpServers that is not an object, or a file of another shape, gives a problem or nothing", () => {
  assert.match(loadMcpConfig(...Object.values(setup({ mcpServers: [] })) as [string, string]).problems[0], /mcpServers must be an object/);
  assert.deepEqual(loadMcpConfig(...Object.values(setup({ models: {} }, [1])) as [string, string]), { servers: [], problems: [] });
});

test("env values never appear in problems", () => {
  const { userFile, ws } = setup({ mcpServers: { s: { command: "x", env: { TOKEN: "SECRET-123", N: 5 } }, t: { command: 7, env: { TOKEN: "SECRET-123" } } } });
  const scan = loadMcpConfig(userFile, ws);
  assert.ok(scan.problems.length >= 2);
  assert.ok(!scan.problems.join("\n").includes("SECRET-123"));
});

test("servers are ordered by name", () => {
  const { userFile, ws } = setup({ mcpServers: { zeta: { command: "x" }, alfa: { command: "x" }, Mu: { command: "x" } } });
  assert.deepEqual(names(loadMcpConfig(userFile, ws)), ["alfa", "Mu", "zeta"]);
});

test("loadConfig keeps mcpServers and the old tier format still works", () => {
  const file = path.join(tempDir(), "mikrobo.config.json");
  put(file, { models: { high: "old-model", low: { model: "m", effort: "off" } }, mcpServers: { s: { command: "x" } } });
  assert.deepEqual(loadConfig(file), {
    models: { high: { model: "ollama/old-model" }, low: { model: "ollama/m", effort: "off" } },
    mcpServers: { s: { command: "x" } },
  });
});

test("loadConfig: non-object mcpServers dropped; missing or broken file returns the empty config", () => {
  const dir = tempDir();
  assert.deepEqual(loadConfig(put(path.join(dir, "a.json"), { models: {}, mcpServers: [1] })), { models: {} });
  assert.deepEqual(loadConfig(path.join(dir, "missing.json")), { models: {} });
  assert.deepEqual(loadConfig(put(path.join(dir, "b.json"), "{ broken")), { models: {} });
});

test("setTierConfig does not delete MCP servers from the file", () => {
  const file = path.join(tempDir(), "mikrobo.config.json");
  put(file, { models: { low: { model: "m" } }, mcpServers: { s: { command: "x", args: ["a"], env: { K: "v" } } } });
  setTierConfig("high", { model: "big", effort: "high" }, file);
  const written = JSON.parse(fs.readFileSync(file, "utf-8"));
  assert.deepEqual(written.mcpServers, { s: { command: "x", args: ["a"], env: { K: "v" } } });
  assert.deepEqual(written.models, { low: { model: "m" }, high: { provider: "ollama", model: "big", effort: "high" } });
});

test("the example config is valid: tiers are read and the example server passes validation", () => {
  const example = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "mikrobo.config.example.json");
  const scan = loadMcpConfig(example, tempDir());
  assert.deepEqual(scan.problems, []);
  assert.deepEqual(scan.servers.map((s) => [s.name, "url" in s ? s.url : s.command]), [
    ["example-remote", "https://mcp.example.com/mcp"],
    ["example-replace-me", "npx"],
  ]);
  assert.equal(loadConfig(example).models.high?.effort, "high");
});
