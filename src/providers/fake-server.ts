import * as http from "node:http";
import { AddressInfo } from "node:net";

export type Seen = { method: string; url: string; headers: http.IncomingHttpHeaders; body: any };
export type Handler = (seen: Seen, res: http.ServerResponse) => void;

// A server on a free port that records what it receives: the way to check a provider adapter without the real service.
export async function fakeServer(handler: Handler): Promise<{ url: string; seen: Seen[]; close: () => Promise<void> }> {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf-8");
      const entry: Seen = { method: req.method ?? "", url: req.url ?? "", headers: req.headers, body: text ? JSON.parse(text) : undefined };
      seen.push(entry);
      handler(entry, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () => new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve()))),
  };
}

export const json = (res: http.ServerResponse, body: unknown, status = 200): void => {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
};
export const lines = (res: http.ServerResponse, parts: unknown[]): void => {
  res.writeHead(200, { "content-type": "application/x-ndjson" }).end(parts.map((p) => JSON.stringify(p) + "\n").join(""));
};
export const sse = (res: http.ServerResponse, events: { event?: string; data: unknown }[]): void => {
  res
    .writeHead(200, { "content-type": "text/event-stream" })
    .end(events.map((e) => `${e.event ? `event: ${e.event}\n` : ""}data: ${typeof e.data === "string" ? e.data : JSON.stringify(e.data)}\n\n`).join(""));
};
