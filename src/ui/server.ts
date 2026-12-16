import * as fs from "node:fs/promises";
import * as http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { AddressInfo } from "node:net";
import { Answer, answerFromWeb, pendingApprovals } from "../approvals.js";
import { getSessionId, sessionFile } from "../agents/sessions.js";
import { isNetworkOn } from "../network.js";
import { pushWebInput } from "./inbox.js";
import { PAGE } from "./page.js";

const DEFAULT_PORT = Number(process.env.UI_PORT) || 4242;
const PORT_ATTEMPTS = 10;
const MAX_BODY_BYTES = 64 * 1024;
const TOKEN_HEADER = "x-mikrobo-token";
const ANSWERS: Answer[] = ["yes", "no", "always"];

async function readEvents(since: number) {
  const lines = (await fs.readFile(sessionFile(), "utf-8").catch(() => "")).split("\n").filter(Boolean);
  return {
    events: lines.slice(since).map((line) => JSON.parse(line)),
    next: lines.length,
    session: getSessionId(),
    network: isNetworkOn(),
    pending: pendingApprovals(),
  };
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("body troppo grande"));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf-8")));
      } catch {
        reject(new Error("JSON non valido"));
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

// La pagina può approvare comandi: senza queste difese, qualunque sito aperto nel browser potrebbe farlo (CSRF, DNS rebinding).
//  - Host: solo localhost/127.0.0.1 sulla nostra porta (contro il DNS rebinding)
//  - token casuale per avvio: richiesto su ogni /api
//  - Origin, se presente, uguale al nostro; le scritture solo JSON (forza il preflight CORS, che non concediamo)
function guard(token: string, getPort: () => number) {
  const tokenBuffer = Buffer.from(token);
  return (req: http.IncomingMessage, needsToken: boolean): string | null => {
    const hosts = [`localhost:${getPort()}`, `127.0.0.1:${getPort()}`];
    if (!hosts.includes(req.headers.host ?? "")) return "host non valido";
    const origin = req.headers.origin;
    if (origin && !hosts.map((h) => `http://${h}`).includes(origin)) return "origin non valido";
    if (!needsToken) return null;

    const given = Buffer.from(String(req.headers[TOKEN_HEADER] ?? ""));
    if (given.length !== tokenBuffer.length || !timingSafeEqual(given, tokenBuffer)) return "token non valido";
    if (req.method === "POST" && !String(req.headers["content-type"] ?? "").startsWith("application/json")) {
      return "content-type non valido";
    }
    return null;
  };
}

export async function startUi(): Promise<string> {
  const token = randomBytes(16).toString("hex");
  let port = DEFAULT_PORT;
  const check = guard(token, () => port);

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const isApi = url.pathname.startsWith("/api/");
    const reject = check(req, isApi);
    if (reject) return void res.writeHead(403, { "content-type": "text/plain" }).end(reject);

    const json = (status: number, body: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

    try {
      if (req.method === "GET" && url.pathname === "/api/events") {
        return json(200, await readEvents(Number(url.searchParams.get("since")) || 0));
      }
      if (req.method === "POST" && url.pathname === "/api/input") {
        const { text } = await readJson(req);
        if (typeof text !== "string" || !text.trim()) return json(400, { error: "testo mancante" });
        pushWebInput(text.trim());
        return json(200, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/api/approve") {
        const { id, answer } = await readJson(req);
        if (typeof id !== "number" || !ANSWERS.includes(answer)) return json(400, { error: "richiesta non valida" });
        return json(200, { ok: answerFromWeb(id, answer) });
      }
      if (req.method === "GET" && url.pathname === "/") {
        return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
      }
      res.writeHead(404).end();
    } catch (err: any) {
      json(400, { error: err.message });
    }
  });

  for (let attempt = 0; attempt < PORT_ATTEMPTS; attempt++) {
    try {
      await listen(server, DEFAULT_PORT + attempt);
      port = (server.address() as AddressInfo).port;
      server.unref();
      return `http://localhost:${port}/?token=${token}`;
    } catch (err: any) {
      if (err.code !== "EADDRINUSE") throw err;
    }
  }
  throw new Error(`Nessuna porta libera per la UI da ${DEFAULT_PORT}`);
}
