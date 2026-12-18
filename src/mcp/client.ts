import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { isHttp, type McpConfigScan, type McpServerDef } from "./config.js";
import { McpAuthStore, McpOAuthProvider } from "./oauth.js";

export const CONNECT_TIMEOUT_MS = 10_000;
export const CALL_TIMEOUT_MS = 60_000;
const MAX_TOOL_PAGES = 20;
const STDERR_TAIL_CHARS = 2000;
const ERROR_TAIL_CHARS = 300;
export const LOGIN_TTL_MS = 10 * 60_000;

export type McpStatus = "off" | "starting" | "ready" | "error" | "login";
export type McpToolInfo = { name: string; description: string; inputSchema: Record<string, unknown> };
export type McpCallResult = { content: unknown[]; isError: boolean };
export type McpInfo = { status: McpStatus; error?: string; tools?: number; authUrl?: string };

// A remote server wants the user to log in: the message carries the link, for the chat and for the model.
export class McpLoginRequired extends Error {
  constructor(
    readonly server: string,
    readonly authUrl: string,
  ) {
    super(`MCP server "${server}" needs a login: open ${authUrl} and sign in, then its tools are ready`);
  }
}

type Login = { name: string; transport: StreamableHTTPClientTransport; authUrl: string; expires: number };

type Conn = {
  name: string;
  key: string; // the definition it was started with: if it changes, the connection is redone
  status: McpStatus;
  error?: string;
  client?: Client;
  transport?: StdioClientTransport | StreamableHTTPClientTransport;
  tools?: McpToolInfo[];
  authUrl?: string; // while status is "login"
  provider?: McpOAuthProvider;
  starting?: Promise<void>;
  closing: boolean; // intentional close: not a server error
  stderrTail: string;
};

const defKey = (def: McpServerDef): string =>
  isHttp(def) ? JSON.stringify([def.url, def.headers, def.oauth]) : JSON.stringify([def.command, def.args, def.env]);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

// One server per name, started on first request and shared by all tabs. No I/O at construction.
export class McpManager {
  private conns = new Map<string, Conn>();
  private logins = new Map<string, Login>(); // by OAuth state
  private hooked = false;
  readonly auth?: McpAuthStore;

  constructor(
    private readonly opts: {
      load: () => McpConfigScan;
      connectTimeoutMs?: number;
      callTimeoutMs?: number;
      authFile?: string; // where remote servers' tokens are kept; without it, no OAuth
      redirectUrl?: () => string | undefined; // the page's callback, once the page listens
    },
  ) {
    if (opts.authFile) this.auth = new McpAuthStore(opts.authFile);
  }

  private get connectTimeout(): number {
    return this.opts.connectTimeoutMs ?? CONNECT_TIMEOUT_MS;
  }
  private get callTimeout(): number {
    return this.opts.callTimeoutMs ?? CALL_TIMEOUT_MS;
  }

  // The config is reread on every request, like loadConfig: a file change applies immediately.
  scan(): McpConfigScan {
    return this.opts.load();
  }

  info(name: string): McpInfo {
    const conn = this.conns.get(name);
    if (!conn) return { status: "off" };
    return {
      status: conn.status,
      ...(conn.error ? { error: conn.error } : {}),
      ...(conn.tools ? { tools: conn.tools.length } : {}),
      ...(conn.status === "login" && conn.authUrl ? { authUrl: conn.authUrl } : {}),
    };
  }

  // Whether tokens are saved for a remote server (they may be expired: the refresh token renews them).
  loggedIn(url: string): boolean {
    return this.auth?.hasTokens(url) ?? false;
  }

  // The user came back from the authorization server: the code becomes tokens, and the next request connects with them.
  // Returns the server's name. The state must be one this process handed out, and recent.
  async finishLogin(state: string, code: string): Promise<string> {
    const login = this.logins.get(state);
    if (!login || login.expires < Date.now()) {
      this.logins.delete(state);
      throw new Error("unknown or expired login: enable the server again to get a new link");
    }
    this.logins.delete(state);
    for (const [other, l] of this.logins) if (l.name === login.name) this.logins.delete(other);
    await login.transport.finishAuth(code);
    const conn = this.conns.get(login.name);
    if (conn?.status === "login") await this.drop(conn);
    return login.name;
  }

  forgetLogin(url: string): void {
    this.auth?.forget(url);
  }

  // Forgets the tokens and the registration kept for a remote server, and closes its connection.
  async logout(name: string): Promise<boolean> {
    const def = this.scan().servers.find((s) => s.name === name);
    if (!def || !isHttp(def)) throw new Error(`not a remote MCP server: ${name}`);
    const conn = this.conns.get(name);
    if (conn) await this.drop(conn);
    for (const [state, l] of this.logins) if (l.name === name) this.logins.delete(state);
    return this.auth?.forget(def.url) ?? false;
  }

  async tools(name: string): Promise<McpToolInfo[]> {
    return (await this.ensure(name)).tools ?? [];
  }

  async call(name: string, tool: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<McpCallResult> {
    const conn = await this.ensure(name);
    try {
      const result: any = await conn.client!.callTool({ name: tool, arguments: args }, undefined, {
        timeout: this.callTimeout,
        ...(signal ? { signal } : {}),
      });
      return Array.isArray(result.content)
        ? { content: result.content, isError: result.isError === true }
        : { content: [{ type: "text", text: JSON.stringify(result.toolResult ?? result) }], isError: false };
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err instanceof UnauthorizedError) throw this.needsLogin(conn, conn.transport);
      if (err instanceof McpError && err.code === ErrorCode.RequestTimeout) {
        throw new Error(`Server "${name}" did not respond within ${Math.round(this.callTimeout / 1000)} s`);
      }
      if (err instanceof McpError && err.code === ErrorCode.ConnectionClosed) {
        throw new Error(`Server "${name}" closed during the call${this.tailOf(conn)}`);
      }
      throw err;
    }
  }

  // Closes servers removed or changed in the config; the others stay connected.
  async reload(): Promise<void> {
    const { servers } = this.scan();
    await Promise.all(
      [...this.conns.values()].map((conn) => {
        const def = servers.find((s) => s.name === conn.name);
        return !def || defKey(def) !== conn.key ? this.drop(conn) : undefined;
      }),
    );
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.conns.values()].map((conn) => this.drop(conn)));
  }

  // One attempt per request: a dead server is retried on the next request, not in a loop.
  private async ensure(name: string): Promise<Conn> {
    const def = this.scan().servers.find((s) => s.name === name);
    if (!def) throw new Error(`MCP server not configured: ${name}`);

    let conn = this.conns.get(name);
    if (conn && conn.key !== defKey(def)) {
      await this.drop(conn);
      conn = undefined;
    }
    if (conn?.status === "ready") return conn;
    // A login link already handed out stays valid for a while: asking again does not invalidate it.
    if (conn?.status === "login" && conn.authUrl && [...this.logins.values()].some((l) => l.name === name && l.expires > Date.now())) {
      throw new McpLoginRequired(name, conn.authUrl);
    }
    if (conn?.starting) {
      await conn.starting;
      return conn;
    }

    if (conn?.client) void this.drop(conn); // a connection that lost its login still holds a client; not awaited, so no other start slips in
    const next: Conn = { name, key: defKey(def), status: "starting", closing: false, stderrTail: "" };
    this.conns.set(name, next);
    this.hookExit();
    next.starting = this.connect(next, def).finally(() => {
      next.starting = undefined;
    });
    await next.starting;
    return next;
  }

  private tailOf(conn: Conn): string {
    const tail = conn.stderrTail.trim().split("\n").at(-1)?.trim().slice(-ERROR_TAIL_CHARS);
    return tail ? `: ${tail}` : "";
  }

  private fail(conn: Conn, message: string): never {
    conn.status = "error";
    conn.error = message;
    conn.tools = undefined;
    throw new Error(message);
  }

  // The SDK has called redirectToAuthorization: the connection waits for the user, with the link to give them.
  private needsLogin(conn: Conn, transport: Conn["transport"]): Error {
    const provider = conn.provider;
    if (!provider?.authUrl || !(transport instanceof StreamableHTTPClientTransport)) {
      const why = this.auth ? "the server refused the credentials and offered no login" : "there is no place to keep tokens";
      conn.status = "error";
      conn.error = `MCP server "${conn.name}" needs a login, but ${why}`;
      conn.tools = undefined;
      return new Error(conn.error);
    }
    const authUrl = provider.authUrl.href;
    if (provider.lastState) this.logins.set(provider.lastState, { name: conn.name, transport, authUrl, expires: Date.now() + LOGIN_TTL_MS });
    conn.status = "login";
    conn.authUrl = authUrl;
    conn.error = undefined;
    conn.tools = undefined;
    return new McpLoginRequired(conn.name, authUrl);
  }

  private makeTransport(conn: Conn, def: McpServerDef): StdioClientTransport | StreamableHTTPClientTransport {
    if (isHttp(def)) {
      const provider = this.auth ? new McpOAuthProvider(this.auth, def.url, def.oauth, this.opts.redirectUrl?.()) : undefined;
      conn.provider = provider;
      return new StreamableHTTPClientTransport(new URL(def.url), {
        ...(provider ? { authProvider: provider } : {}),
        requestInit: { headers: def.headers },
      });
    }
    // The transport merges env into a minimal environment (HOME, PATH, USER…): MIKROBO's environment does not reach the server.
    const transport = new StdioClientTransport({ command: def.command, args: def.args, env: def.env, stderr: "pipe" });
    transport.stderr?.on("data", (chunk: Buffer) => {
      conn.stderrTail = (conn.stderrTail + chunk.toString()).slice(-STDERR_TAIL_CHARS);
    });
    return transport;
  }

  private async connect(conn: Conn, def: McpServerDef): Promise<void> {
    const transport = this.makeTransport(conn, def);
    const client = new Client({ name: "mikrobo", version: "0.1.0" });
    conn.client = client;
    conn.transport = transport;
    client.onclose = () => {
      if (conn.closing || conn.client !== client) return;
      conn.status = "error";
      conn.error = `the server closed${this.tailOf(conn)}`;
      conn.tools = undefined;
    };

    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no response within ${Math.round(this.connectTimeout / 1000)} s`)), this.connectTimeout);
      });
      await Promise.race([client.connect(transport, { timeout: this.connectTimeout }), timeout]);
      conn.tools = await Promise.race([this.listTools(client), timeout]);
      conn.status = "ready";
      conn.error = undefined;
    } catch (err) {
      conn.closing = true; // closing a transport that failed is not a server error
      await transport.close().catch(() => {}); // a badly started process must not stay alive
      conn.closing = false;
      conn.client = undefined;
      conn.transport = undefined;
      if (err instanceof UnauthorizedError) throw this.needsLogin(conn, transport);
      this.fail(conn, `MCP server "${def.name}" not started: ${messageOf(err)}${this.tailOf(conn)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  private async listTools(client: Client): Promise<McpToolInfo[]> {
    const tools: McpToolInfo[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_TOOL_PAGES; page++) {
      const result = await client.listTools(cursor ? { cursor } : undefined, { timeout: this.connectTimeout });
      for (const tool of result.tools) {
        tools.push({
          name: tool.name,
          description: tool.description ?? "",
          inputSchema: tool.inputSchema as Record<string, unknown>,
        });
      }
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    return tools;
  }

  private async drop(conn: Conn): Promise<void> {
    conn.closing = true;
    if (this.conns.get(conn.name) === conn) this.conns.delete(conn.name);
    await conn.starting?.catch(() => {});
    await conn.client?.close().catch(() => {});
    conn.client = undefined;
    conn.transport = undefined;
  }

  // When MIKROBO exits, servers must not be left orphaned. They are killed synchronously, and for signals
  // (Ctrl-C does not go through "exit") the signal is re-raised afterwards, so the default behaviour stays the same.
  private hookExit(): void {
    if (this.hooked) return;
    this.hooked = true;
    const killAll = () => {
      for (const conn of this.conns.values()) {
        const pid = conn.transport instanceof StdioClientTransport ? conn.transport.pid : null;
        if (pid) {
          try {
            process.kill(pid, "SIGTERM");
          } catch {
            // already terminated
          }
        }
      }
    };
    process.once("exit", killAll);
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      process.once(signal, () => {
        killAll();
        process.kill(process.pid, signal);
      });
    }
  }
}
