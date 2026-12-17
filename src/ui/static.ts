import * as fs from "node:fs";
import type * as http from "node:http";
import * as path from "node:path";
import { pipeline } from "node:stream";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".map": "application/json",
};

export class MalformedPath extends Error {}

function realRoot(root: string): string | null {
  try {
    return fs.realpathSync(root);
  } catch {
    return null;
  }
}

export function resolveStatic(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new MalformedPath("malformed path");
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const base = realRoot(root);
  if (!base) return null;

  const wanted = decoded === "/" ? "/index.html" : decoded;
  let real: string;
  try {
    real = fs.realpathSync(path.resolve(base, "." + wanted));
  } catch {
    return null;
  }
  if (!real.startsWith(base + path.sep)) return null;
  return fs.statSync(real).isFile() ? real : null;
}

export function serveStatic(root: string, req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
  const text = (status: number, body: string) =>
    void res.writeHead(status, { "content-type": "text/plain; charset=utf-8" }).end(body);

  if (req.method !== "GET" && req.method !== "HEAD") return text(405, "method not allowed");

  let file: string | null;
  try {
    file = resolveStatic(root, pathname);
  } catch (err) {
    if (err instanceof MalformedPath) return text(400, "malformed path");
    throw err;
  }
  if (!file) {
    const isIndex = pathname === "/" || pathname === "/index.html";
    return isIndex ? text(503, "UI not built: run npm run build") : text(404, "not found");
  }

  const immutable = pathname.startsWith("/assets/");
  res.writeHead(200, {
    "content-type": CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
    "content-length": fs.statSync(file).size,
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
  });
  if (req.method === "HEAD") return void res.end();
  pipeline(fs.createReadStream(file), res, (err) => err && res.destroy());
}
