import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import type { McpConfigScan, McpServerDef } from "./config.js";

export const CONNECT_TIMEOUT_MS = 10_000;
export const CALL_TIMEOUT_MS = 60_000;
const MAX_TOOL_PAGES = 20;
const STDERR_TAIL_CHARS = 2000;
const ERROR_TAIL_CHARS = 300;

export type McpStatus = "off" | "starting" | "ready" | "error";
export type McpToolInfo = { name: string; description: string; inputSchema: Record<string, unknown> };
export type McpCallResult = { content: unknown[]; isError: boolean };
export type McpInfo = { status: McpStatus; error?: string; tools?: number };

type Conn = {
  name: string;
  key: string; // the definition it was started with: if it changes, the connection is redone
  status: McpStatus;
  error?: string;
  client?: Client;
  transport?: StdioClientTransport;
  tools?: McpToolInfo[];
  starting?: Promise<void>;
  closing: boolean; // intentional close: not a server error
  stderrTail: string;
};

const defKey = ({ command, args, env }: McpServerDef): string => JSON.stringify([command, args, env]);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

// One server per name, started on first request and shared by all tabs. No I/O at construction.
export class McpManager {
  private conns = new Map<string, Conn>();
  private hooked = false;

  constructor(
    private readonly opts: { load: () => McpConfigScan; connectTimeoutMs?: number; callTimeoutMs?: number },
  ) {}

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
    return { status: conn.status, ...(conn.error ? { error: conn.error } : {}), ...(conn.tools ? { tools: conn.tools.length } : {}) };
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
    if (conn?.starting) {
      await conn.starting;
      return conn;
    }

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

  private async connect(conn: Conn, def: McpServerDef): Promise<void> {
    // The transport merges env into a minimal environment (HOME, PATH, USER…): MIKROBO's environment does not reach the server.
    const transport = new StdioClientTransport({ command: def.command, args: def.args, env: def.env, stderr: "pipe" });
    transport.stderr?.on("data", (chunk: Buffer) => {
      conn.stderrTail = (conn.stderrTail + chunk.toString()).slice(-STDERR_TAIL_CHARS);
    });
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
      await transport.close().catch(() => {}); // a badly started process must not stay alive
      conn.client = undefined;
      conn.transport = undefined;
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
        const pid = conn.transport?.pid;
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
