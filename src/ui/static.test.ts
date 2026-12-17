import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { MalformedPath, resolveStatic, serveStatic } from "./static.js";

function makeRoot() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-static-")));
  const root = path.join(base, "web");
  fs.mkdirSync(path.join(root, "assets"), { recursive: true });
  fs.writeFileSync(path.join(root, "index.html"), "<!doctype html>");
  fs.writeFileSync(path.join(root, "assets", "app-abc.js"), "console.log(1)");
  fs.writeFileSync(path.join(base, "secret.txt"), "secret");
  fs.symlinkSync(path.join(base, "secret.txt"), path.join(root, "link.txt"));
  return { base, root };
}

test("resolveStatic serves files inside the root", () => {
  const { root } = makeRoot();
  assert.equal(resolveStatic(root, "/"), path.join(root, "index.html"));
  assert.equal(resolveStatic(root, "/index.html"), path.join(root, "index.html"));
  assert.equal(resolveStatic(root, "/assets/app-abc.js"), path.join(root, "assets", "app-abc.js"));
});

test("resolveStatic refuses anything outside the root, directories and missing files", () => {
  const { root } = makeRoot();
  for (const p of ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/%2e%2e/%2e%2e/secret.txt", "/%2F..%2Fsecret.txt",
    "/index.html%00", "/assets\\..\\..\\secret.txt", "/%5C..%5Csecret.txt", "/link.txt", "/assets", "/missing.js"]) {
    assert.equal(resolveStatic(root, p), null, p);
  }
});

test("resolveStatic throws MalformedPath on bad encoding and returns null for a missing root", () => {
  const { root } = makeRoot();
  assert.throws(() => resolveStatic(root, "/%E0%A4%A"), MalformedPath);
  assert.equal(resolveStatic(path.join(root, "nope"), "/"), null);
});

async function serve(root: string) {
  const server = http.createServer((req, res) => serveStatic(root, req, res, new URL(`http://x${req.url}`).pathname));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const request = (method: string, p: string) =>
    new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, method, path: p }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body }));
      });
      req.on("error", reject);
      req.end();
    });
  return { request, close: () => new Promise<void>((r) => server.close(() => r())) };
}

test("serveStatic sets content type and cache headers, and HEAD has no body", async () => {
  const { root } = makeRoot();
  const s = await serve(root);
  try {
    const asset = await s.request("GET", "/assets/app-abc.js");
    assert.equal(asset.status, 200);
    assert.equal(asset.headers["content-type"], "text/javascript; charset=utf-8");
    assert.equal(asset.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(asset.headers["x-content-type-options"], "nosniff");
    assert.equal(asset.body, "console.log(1)");

    const index = await s.request("GET", "/");
    assert.equal(index.headers["content-type"], "text/html; charset=utf-8");
    assert.equal(index.headers["cache-control"], "no-cache");

    const head = await s.request("HEAD", "/assets/app-abc.js");
    assert.equal(head.status, 200);
    assert.equal(head.body, "");

    assert.equal((await s.request("POST", "/")).status, 405);
    assert.equal((await s.request("GET", "/../secret.txt")).status, 404);
    assert.equal((await s.request("GET", "/%E0%A4%A")).status, 400);
  } finally {
    await s.close();
  }
});

test("serveStatic answers 503 when the UI is not built, without throwing", async () => {
  const { root } = makeRoot();
  fs.rmSync(path.join(root, "index.html"));
  const missingIndex = await serve(root);
  const missingRoot = await serve(path.join(root, "does-not-exist"));
  try {
    const a = await missingIndex.request("GET", "/");
    assert.equal(a.status, 503);
    assert.equal(a.body, "UI not built: run npm run build");
    assert.equal((await missingRoot.request("GET", "/")).status, 503);
  } finally {
    await missingIndex.close();
    await missingRoot.close();
  }
});
