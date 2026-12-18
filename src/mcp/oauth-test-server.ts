// Fake remote MCP server with its own OAuth authorization server, only for the tests: streamable HTTP on 127.0.0.1,
// protected resource metadata, authorization server metadata, dynamic client registration, PKCE (S256), refresh tokens.
// The /authorize step needs no user: it redirects straight back with a code, as a browser would after the login.
import * as http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

export type FakeOAuthServer = {
  url: string; // the MCP endpoint
  stats: { registrations: number; codeGrants: number; refreshGrants: number; mcpCalls: number };
  lastAuthorize?: URLSearchParams;
  expireAccessTokens(): void; // the next MCP request gets a 401: the client must refresh
  revokeAll(): void; // refresh tokens too: the client must log in again
  close(): Promise<void>;
};

const id = () => randomBytes(12).toString("hex");
const b64url = (buf: Buffer) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function mcpServer(): Server {
  const server = new Server({ name: "oauth-test-server", version: "0.0.1" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [{ name: "whoami", description: "Who the token belongs to", inputSchema: { type: "object" as const, properties: {} } }],
  }));
  server.setRequestHandler(CallToolRequestSchema, async () => ({ content: [{ type: "text" as const, text: "you are the test user" }] }));
  return server;
}

export async function startOAuthServer(): Promise<FakeOAuthServer> {
  const clients = new Map<string, { redirect_uris: string[] }>();
  const codes = new Map<string, { clientId: string; challenge: string; redirectUri: string }>();
  let access = new Set<string>();
  let refresh = new Set<string>();
  let origin = "";

  const fake: FakeOAuthServer = {
    url: "",
    stats: { registrations: 0, codeGrants: 0, refreshGrants: 0, mcpCalls: 0 },
    expireAccessTokens: () => void (access = new Set()),
    revokeAll: () => {
      access = new Set();
      refresh = new Set();
    },
    close: async () => {},
  };

  const json = (res: http.ServerResponse, status: number, body: unknown) =>
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  const issue = () => {
    const tokens = { access_token: `at-${id()}`, refresh_token: `rt-${id()}`, token_type: "Bearer", expires_in: 3600 };
    access.add(tokens.access_token);
    refresh.add(tokens.refresh_token);
    return tokens;
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", origin);
    try {
      if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
        return json(res, 200, { resource: `${origin}/mcp`, authorization_servers: [origin] });
      }
      if (url.pathname === "/.well-known/oauth-authorization-server") {
        return json(res, 200, {
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          registration_endpoint: `${origin}/register`,
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["none"],
        });
      }
      if (url.pathname === "/register" && req.method === "POST") {
        const meta = JSON.parse(await readBody(req));
        const clientId = `client-${id()}`;
        clients.set(clientId, { redirect_uris: meta.redirect_uris });
        fake.stats.registrations++;
        return json(res, 201, { ...meta, client_id: clientId, client_id_issued_at: Math.floor(Date.now() / 1000) });
      }
      if (url.pathname === "/authorize") {
        fake.lastAuthorize = url.searchParams;
        const p = url.searchParams;
        const client = clients.get(p.get("client_id") ?? "");
        const redirectUri = p.get("redirect_uri") ?? "";
        if (!client || !client.redirect_uris.includes(redirectUri) || p.get("code_challenge_method") !== "S256") {
          return json(res, 400, { error: "invalid_request" });
        }
        const code = `code-${id()}`;
        codes.set(code, { clientId: p.get("client_id")!, challenge: p.get("code_challenge")!, redirectUri });
        const back = new URL(redirectUri);
        back.searchParams.set("code", code);
        back.searchParams.set("state", p.get("state") ?? "");
        return void res.writeHead(302, { location: back.href }).end();
      }
      if (url.pathname === "/token" && req.method === "POST") {
        const p = new URLSearchParams(await readBody(req));
        if (p.get("grant_type") === "authorization_code") {
          const grant = codes.get(p.get("code") ?? "");
          codes.delete(p.get("code") ?? "");
          const verifier = p.get("code_verifier") ?? "";
          if (!grant || grant.clientId !== p.get("client_id") || grant.redirectUri !== p.get("redirect_uri")) {
            return json(res, 400, { error: "invalid_grant" });
          }
          if (b64url(createHash("sha256").update(verifier).digest()) !== grant.challenge) return json(res, 400, { error: "invalid_grant" });
          fake.stats.codeGrants++;
          return json(res, 200, issue());
        }
        if (p.get("grant_type") === "refresh_token") {
          const token = p.get("refresh_token") ?? "";
          if (!refresh.delete(token)) return json(res, 400, { error: "invalid_grant" });
          fake.stats.refreshGrants++;
          return json(res, 200, issue());
        }
        return json(res, 400, { error: "unsupported_grant_type" });
      }
      if (url.pathname === "/mcp") {
        const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
        if (!bearer || !access.has(bearer)) {
          return void res
            .writeHead(401, { "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"` })
            .end();
        }
        if (req.method !== "POST") return void res.writeHead(405).end();
        fake.stats.mcpCalls++;
        const body = JSON.parse(await readBody(req));
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        const mcp = mcpServer();
        res.on("close", () => void transport.close().then(() => mcp.close()));
        await mcp.connect(transport);
        return await transport.handleRequest(req, res, body);
      }
      res.writeHead(404).end();
    } catch (err) {
      if (!res.headersSent) json(res, 500, { error: String(err) });
    }
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake.url = `${origin}/mcp`;
  fake.close = () => new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve())));
  return fake;
}
