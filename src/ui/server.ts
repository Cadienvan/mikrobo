import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import { fileURLToPath } from "node:url";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { AddressInfo } from "node:net";
import { Answer, answerApproval, pendingApprovals } from "../approvals.js";
import { findModel, listCatalog, modelIssue, scanProviders } from "../agents/catalog.js";
import { loadProviders, locate } from "../providers/registry.js";
import { applyTier, getEffort, getModel, matchingTier, setModel } from "../agents/model.js";
import { isActive, killSubAgent } from "../agents/registry.js";
import { archiveSession, deleteSession, listSessions, readSession, sessionFile } from "../agents/sessions.js";
import { contextUsage } from "../agents/usage.js";
import { Conversation, conversations, current, findConversation, runIn } from "../conversation.js";
import { answerQuestion, openQuestions } from "../questions.js";
import { subscribe } from "../hub.js";
import { closeConversation, openConversation, resumableConfig, sessionOpenIn, stopTurn } from "../lifecycle.js";
import { runEphemeral, suggestions } from "../commands/index.js";
import { applyEffort } from "../commands/model.js";
import { TIERS, Tier, loadConfig, setTierConfig, tierPreset } from "../config.js";
import { describeSetup, needsSetup, removeProvider, saveProvider } from "../setup.js";
import { isNetworkOn, setNetwork } from "../network.js";
import { toRange } from "../analytics/range.js";
import { analytics, safely } from "../analytics/store.js";
import { schedules } from "../schedules/store.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { USER_DIR } from "../user-dir.js";
import { workspaceFiles } from "../mentions.js";
import { mcpPlaces } from "../commands/mcp.js";
import { mcp } from "../mcp/default.js";
import { addServer, removeServer } from "../mcp/manage.js";
import { disableServer, enableServer } from "../mcp/tools.js";
import { pushWebInput } from "./inbox.js";
import { serveStatic } from "./static.js";
import { tabView } from "./tab-view.js";

const DEFAULT_PORT = Number(process.env.UI_PORT) || 4242;
const PORT_ATTEMPTS = 10;
const MAX_BODY_BYTES = 64 * 1024;
const TOKEN_HEADER = "x-mikrobo-token";
const ANSWERS: Answer[] = ["yes", "no", "always"];

function readHistory(sessionId: string): unknown[] {
  const text = fs.readFileSync(sessionFile(sessionId), "utf-8");
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

function readState(conversation: Conversation) {
  const tiers = loadConfig().models;
  return {
    type: "state",
    workspace: WORKSPACE,
    home: os.homedir(),
    tabs: [...conversations.values()].map((c) => tabView(c, tiers)),
    network: isNetworkOn(),
    setupNeeded: needsSetup(loadConfig()),
    context: contextUsage(conversation),
    pending: pendingApprovals(conversation),
    questions: openQuestions(conversation),
    queued: conversation.webInputs,
  };
}

// One JSON line per update: first the whole session ("reset"), then only what is new.
// Reading and subscribing are synchronous: no event can slip in between.
function openStream(res: http.ServerResponse, conversation: Conversation): void {
  res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" });
  const send = (message: unknown) => res.write(JSON.stringify(message) + "\n");

  const sendSession = () =>
    send({
      type: "reset",
      tab: conversation.tabId,
      session: conversation.sessionId,
      events: readHistory(conversation.sessionId),
      busy: conversation.busy,
      activeAgents: [...conversation.agents.values()].filter(isActive).map((a) => a.id),
      partials: Object.fromEntries(conversation.partials),
    });

  let stateQueued = false;
  const queueState = () => {
    if (stateQueued) return;
    stateQueued = true;
    setImmediate(() => {
      stateQueued = false;
      if (res.writable) send(readState(conversation));
    });
  };

  sendSession();
  send(readState(conversation));
  const unsubscribe = subscribe((update) => {
    if (update.type === "state") {
      if (!conversation.closed) return queueState();
      unsubscribe();
      return void res.end();
    }
    if (update.conversation !== conversation) return;
    if (update.type === "session") sendSession();
    else if (update.type === "event") send({ type: "event", event: update.event });
    else send({ type: "delta", agent: update.agent, text: update.text, ...(update.reasoning ? { reasoning: true } : {}) });
  });
  res.on("close", unsubscribe);
}

async function readConfig() {
  const tiers = loadConfig().models;
  const { models, problems } = await scanProviders();
  // The models in use, and what is wrong with them. A provider that does not answer says nothing about its models.
  const providers = loadProviders();
  const silent = new Set(problems.map((p) => p.provider));
  const issues: Record<string, string> = {};
  for (const ref of [getModel(), ...TIERS.map((t) => tierPreset(tiers, t)?.model)]) {
    if (!ref || silent.has(locate(ref, providers)?.provider.id ?? "")) continue;
    const issue = modelIssue(models, ref, providers);
    if (issue) issues[ref] = issue;
  }
  return {
    main: { model: getModel(), effort: getEffort() ?? null, tier: matchingTier(current()) },
    tiers: Object.fromEntries(TIERS.map((t) => [t, { model: tiers[t]?.model ?? null, effort: tiers[t]?.effort ?? null }])),
    effective: Object.fromEntries(TIERS.map((t) => [t, { model: tierPreset(tiers, t)?.model ?? null, effort: tierPreset(tiers, t)?.effort ?? null }])),
    models,
    issues,
    ...(problems.length ? { warning: problems.map((p) => p.error).join("; ") } : {}),
  };
}

// Same rules as the /model and /effort commands: "main" is the requesting tab, the other targets are the tiers.
// With "main" a tier can be given: the tab takes its model and effort.
async function writeConfig(body: any): Promise<string | null> {
  const { target, model, effort, tier } = body ?? {};
  if (target !== "main" && !TIERS.includes(target)) return "invalid target";
  if (tier !== undefined) {
    if (target !== "main" || !TIERS.includes(tier)) return "invalid tier";
    const preset = loadConfig().models[tier as Tier]?.model;
    const issue = preset && modelIssue(await listCatalog(), preset);
    if (issue) return `the ${tier} tier model, ${preset}, is not usable (${issue})`;
    applyTier(tier);
    return null;
  }
  if (model !== undefined && model !== null) {
    if (typeof model !== "string") return "invalid model";
    const catalog = await listCatalog();
    const found = findModel(catalog, model);
    if ("error" in found) return found.error;
    const issue = modelIssue(catalog, found.ref);
    if (issue) return `model not usable (${issue})`;
    if (target === "main") setModel(found.ref);
    else setTierConfig(target as Tier, { model: found.ref });
  }
  if (effort !== undefined) {
    const error = applyEffort(effort ?? "default", target === "main" ? undefined : target);
    if (/invalid/i.test(error)) return error;
  }
  return null;
}

// What the page shows of the MCP servers: command and arguments, but only the names of env variables (values may be secrets).
function readMcp(conversation: Conversation) {
  const { servers, problems } = mcp.scan();
  return {
    servers: servers.map((s) => ({
      name: s.name,
      source: s.source,
      command: s.command,
      args: s.args,
      envKeys: Object.keys(s.env),
      ...mcp.info(s.name),
      enabled: conversation.mcpEnabled.has(s.name),
    })),
    problems,
  };
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === "string");

// Same operations as /mcp: errors reach the page as 400.
async function changeMcp(conversation: Conversation, body: any): Promise<string> {
  const { action, name, scope } = body ?? {};
  if (typeof name !== "string" || !name) throw new Error("missing name");
  if (scope !== undefined && scope !== "user" && scope !== "project") throw new Error("invalid scope");
  if (action === "add") {
    const { command, args = [], env = {} } = body;
    if (typeof command !== "string" || !command.trim()) throw new Error("missing command");
    if (!isStrings(args)) throw new Error("args must be a list of strings");
    if (typeof env !== "object" || env === null || Array.isArray(env) || !Object.values(env).every((v) => typeof v === "string")) {
      throw new Error("env must be an object with string values");
    }
    return addServer(mcpPlaces(), { name, scope: scope ?? "user", command: command.trim(), args, env });
  }
  if (action === "remove") return removeServer(mcpPlaces(), conversation, name, scope);
  if (action === "enable") return `${await enableServer(conversation, mcp, name)} tools`;
  if (action === "disable") return String(disableServer(conversation, name));
  throw new Error("invalid action");
}

const readSchedules = () => ({ schedules: schedules.list().map((s) => ({ ...s, here: s.workspace === WORKSPACE })) });

// Same operations as /schedule: errors reach the page as 400.
async function changeSchedule({ action, id, cadence }: any): Promise<void> {
  if (typeof id !== "string") throw new Error("missing id");
  if (action === "pause") await schedules.pause(id);
  else if (action === "resume") await schedules.resume(id);
  else if (action === "delete") await schedules.remove(id);
  else if (action === "edit" && typeof cadence === "string") await schedules.edit(id, cadence);
  else throw new Error("invalid action");
}

async function openSessionTab(session: string): Promise<Conversation> {
  const open = sessionOpenIn(session);
  if (open) return open;
  const saved = readSession(session, WORKSPACE);
  if (typeof saved === "string") throw new Error(saved);
  const { config } = await resumableConfig(saved);
  return sessionOpenIn(saved.id) ?? openConversation(saved.id, saved.messages, config);
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("body too large"));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf-8")));
      } catch {
        reject(new Error("invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function listen(server: http.Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

// The page can approve commands: without these defences, any site open in the browser could do it (CSRF, DNS rebinding).
//  - Host: only localhost/127.0.0.1 on our port (against DNS rebinding)
//  - random token per start: required on every /api
//  - Origin, if present, equal to ours; writes JSON only (forces the CORS preflight, which we never grant)
function guard(token: string, getPort: () => number) {
  const tokenBuffer = Buffer.from(token);
  return (req: http.IncomingMessage, needsToken: boolean): string | null => {
    const hosts = [`localhost:${getPort()}`, `127.0.0.1:${getPort()}`];
    if (!hosts.includes(req.headers.host ?? "")) return "invalid host";
    const origin = req.headers.origin;
    if (origin && !hosts.map((h) => `http://${h}`).includes(origin)) return "invalid origin";
    if (!needsToken) return null;

    const given = Buffer.from(String(req.headers[TOKEN_HEADER] ?? ""));
    if (given.length !== tokenBuffer.length || !timingSafeEqual(given, tokenBuffer)) return "invalid token";
    if (req.method === "POST" && !String(req.headers["content-type"] ?? "").startsWith("application/json")) {
      return "invalid content-type";
    }
    return null;
  };
}

export async function startUi(): Promise<{ url: string; close: () => Promise<void> }> {
  const token = randomBytes(16).toString("hex");
  let port = DEFAULT_PORT;
  const check = guard(token, () => port);
  const webRoot = fileURLToPath(new URL("../web/", import.meta.url));

  const server = http.createServer(async (req, res) => {
    const json = (status: number, body: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

    try {
      const url = new URL(`http://localhost${req.url}`);
      // Decide on the normalized path, the same one used for routing: "/./api/input" must require the token.
      const reject = check(req, url.pathname.startsWith("/api/"));
      if (reject) return void res.writeHead(403, { "content-type": "text/plain" }).end(reject);
      if (!url.pathname.startsWith("/api/")) return serveStatic(webRoot, req, res, url.pathname);

      // Every api request belongs to the tab given in ?tab=. Only the stream falls back to the first one if the tab is gone:
      // the others would act on a conversation other than the one the user sees.
      const tabId = url.searchParams.get("tab");
      if (tabId && !conversations.has(tabId) && url.pathname !== "/api/stream") return json(404, { error: "tab closed" });
      const conversation = findConversation(tabId);
      if (!conversation) return json(503, { error: "no conversation" });

      await runIn(conversation, async () => {
        if (req.method === "GET" && url.pathname === "/api/stream") {
          return openStream(res, conversation);
        }
        if (req.method === "POST" && url.pathname === "/api/stop") {
          return json(200, { ok: stopTurn(conversation) });
        }
        if (req.method === "POST" && url.pathname === "/api/input") {
          const { text } = await readJson(req);
          if (typeof text !== "string" || !text.trim()) return json(400, { error: "missing text" });
          const ephemeral = await runEphemeral(text.trim(), { conversation });
          if (ephemeral) return json(200, { ok: true, ...ephemeral });
          pushWebInput(text.trim());
          return json(200, { ok: true });
        }
        if (req.method === "POST" && url.pathname === "/api/approve") {
          const { id, answer } = await readJson(req);
          if (typeof id !== "number" || !ANSWERS.includes(answer)) return json(400, { error: "invalid request" });
          return json(200, { ok: answerApproval(id, answer) });
        }
        if (req.method === "POST" && url.pathname === "/api/answer") {
          const { ids, text, recommended, restOfTurn } = await readJson(req);
          const answer = typeof text === "string" ? text.trim() : "";
          // Explicit ids avoid accepting a question that arrived while the user was clicking.
          if (!Array.isArray(ids) || (!answer && recommended !== true)) return json(400, { error: "invalid answer" });
          const done = ids.filter((id) => answerQuestion(id, answer || undefined, restOfTurn === true));
          return json(200, { ok: done.length > 0 });
        }
        if (req.method === "GET" && url.pathname === "/api/sessions") {
          return json(200, {
            current: conversation.sessionId,
            sessions: listSessions(WORKSPACE).map((s) => ({ ...s, openIn: sessionOpenIn(s.id)?.tabId ?? null })),
          });
        }
        if (req.method === "POST" && (url.pathname === "/api/sessions/archive" || url.pathname === "/api/sessions/delete")) {
          const { id } = await readJson(req);
          if (typeof id !== "string" || !id) return json(400, { error: "missing id" });
          // A session a tab shows is in use: close the tab first.
          if (sessionOpenIn(id)) return json(409, { error: "the session is open in a tab: close it first" });
          if (url.pathname.endsWith("/archive")) return json(200, { ok: archiveSession(id, WORKSPACE) });
          const ok = deleteSession(id, WORKSPACE);
          if (ok) safely((store) => store.forgetSession(WORKSPACE, id));
          return json(200, { ok });
        }
        if (req.method === "GET" && url.pathname === "/api/suggestions") {
          return json(200, suggestions(USER_DIR, WORKSPACE));
        }
        if (req.method === "GET" && url.pathname === "/api/files") {
          return json(200, workspaceFiles(WORKSPACE, USER_DIR));
        }
        if (req.method === "GET" && url.pathname === "/api/config") {
          return json(200, await readConfig());
        }
        if (req.method === "POST" && url.pathname === "/api/config") {
          const error = await writeConfig(await readJson(req));
          return error ? json(400, { error }) : json(200, await readConfig());
        }
        if (req.method === "GET" && url.pathname === "/api/setup") {
          return json(200, await describeSetup());
        }
        if (req.method === "POST" && url.pathname === "/api/providers") {
          // The key comes in the body and goes straight into the config file: it is never echoed back.
          const { remove, ...provider } = await readJson(req);
          if (typeof provider.id !== "string") return json(400, { error: "missing name" });
          if (remove === true) removeProvider(provider.id);
          else saveProvider(provider);
          return json(200, await describeSetup());
        }
        if (req.method === "POST" && url.pathname === "/api/network") {
          const { on } = await readJson(req);
          if (typeof on !== "boolean") return json(400, { error: "invalid value" });
          setNetwork(on);
          return json(200, { network: on });
        }
        if (req.method === "POST" && url.pathname === "/api/tabs/new") {
          const { session } = await readJson(req);
          const opened = typeof session === "string" ? await openSessionTab(session) : openConversation();
          return json(200, { tab: opened.tabId });
        }
        if (req.method === "GET" && url.pathname === "/api/schedules") {
          return json(200, readSchedules());
        }
        if (req.method === "POST" && url.pathname === "/api/schedules") {
          await changeSchedule(await readJson(req));
          return json(200, readSchedules());
        }
        if (req.method === "GET" && url.pathname === "/api/schedules/runs") {
          return json(200, { runs: schedules.history(url.searchParams.get("id") ?? "").runs });
        }
        if (req.method === "GET" && url.pathname === "/api/analytics") {
          const range = toRange(url.searchParams.get("from") || undefined, url.searchParams.get("to") || undefined);
          const report = analytics().report(range);
          // A session opens only in its own folder: the page offers "Open session" only for this one.
          const folders = report.folders.map((f) => ({ ...f, here: f.workspace === WORKSPACE }));
          return json(200, { enabled: analytics().isEnabled(), ...report, folders });
        }
        if (req.method === "POST" && url.pathname === "/api/analytics") {
          const { on } = await readJson(req);
          if (typeof on !== "boolean") return json(400, { error: "invalid value" });
          analytics().setEnabled(on);
          return json(200, { enabled: on });
        }
        if (req.method === "GET" && url.pathname === "/api/mcp") {
          return json(200, readMcp(conversation));
        }
        if (req.method === "POST" && url.pathname === "/api/mcp") {
          const message = await changeMcp(conversation, await readJson(req));
          return json(200, { ...readMcp(conversation), message });
        }
        if (req.method === "POST" && url.pathname === "/api/tabs/close") {
          const { id } = await readJson(req);
          const target = conversations.get(id);
          return json(200, { ok: target ? closeConversation(target) : false });
        }
        if (req.method === "POST" && url.pathname === "/api/agents/kill") {
          const { id } = await readJson(req);
          return json(200, { ok: typeof id === "string" && killSubAgent(id) });
        }
        res.writeHead(404).end();
      });
    } catch (err: any) {
      if (res.headersSent) return void res.destroy();
      json(400, { error: err.message });
    }
  });

  for (let attempt = 0; attempt < PORT_ATTEMPTS; attempt++) {
    try {
      await listen(server, DEFAULT_PORT + attempt);
      port = (server.address() as AddressInfo).port;
      const close = () => new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve())));
      return { url: `http://localhost:${port}/?token=${token}`, close };
    } catch (err: any) {
      if (err.code !== "EADDRINUSE") throw err;
    }
  }
  throw new Error(`No free port for the UI from ${DEFAULT_PORT}`);
}
