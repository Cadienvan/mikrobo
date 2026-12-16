import * as fs from "node:fs/promises";
import * as http from "node:http";
import { ACTIVITY_FILE } from "../agents/activity.js";
import { PAGE } from "./page.js";

const DEFAULT_PORT = Number(process.env.UI_PORT) || 4242;
const PORT_ATTEMPTS = 10;

async function readEvents(since: number): Promise<{ events: unknown[]; next: number }> {
  const lines = (await fs.readFile(ACTIVITY_FILE, "utf-8").catch(() => "")).split("\n").filter(Boolean);
  return { events: lines.slice(since).map((line) => JSON.parse(line)), next: lines.length };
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

export async function startUi(): Promise<string> {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/api/events") {
      const body = await readEvents(Number(url.searchParams.get("since")) || 0);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    } else if (url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
    } else {
      res.writeHead(404).end();
    }
  });

  for (let port = DEFAULT_PORT; port < DEFAULT_PORT + PORT_ATTEMPTS; port++) {
    try {
      await listen(server, port);
      server.unref();
      return `http://localhost:${port}`;
    } catch (err: any) {
      if (err.code !== "EADDRINUSE") throw err;
    }
  }
  throw new Error(`Nessuna porta libera per la UI da ${DEFAULT_PORT}`);
}
