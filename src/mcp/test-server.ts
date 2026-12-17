// Fake MCP server, only for the client.test.ts tests: speaks stdio with the low-level SDK.
// Arguments: --hang (never responds), --hang-list (connects but never lists tools), --exit (exits immediately writing to stderr),
// --immortal (stays alive even without stdin).
import * as fs from "node:fs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const flags = new Set(process.argv.slice(2));
if (process.env.START_LOG) fs.appendFileSync(process.env.START_LOG, `${process.pid}\n`); // one start, one line with the pid: tests count and check the processes
if (flags.has("--exit")) {
  console.error("fake server startup error");
  process.exit(3);
}
if (flags.has("--hang")) setInterval(() => {}, 1 << 30);
else {
  const schema = (properties: Record<string, unknown> = {}) => ({ type: "object" as const, properties });
  const pages: Record<string, { name: string; description: string; inputSchema: ReturnType<typeof schema> }[]> = {
    "": [
      { name: "echo", description: "Repeats the text", inputSchema: schema({ text: { type: "string" } }) },
      { name: "env", description: "Value of an environment variable", inputSchema: schema({ name: { type: "string" } }) },
      { name: "fail", description: "Returns an error", inputSchema: schema() },
    ],
    p2: [
      { name: "slow", description: "Waits", inputSchema: schema({ ms: { type: "number" } }) },
      { name: "crash", description: "Terminates the process", inputSchema: schema() },
      { name: "pid", description: "Process pid", inputSchema: schema() },
    ],
  };

  const server = new Server({ name: "test-server", version: "0.0.1" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async ({ params }) => {
    if (flags.has("--hang-list")) return new Promise<never>(() => {});
    const cursor = params?.cursor ?? "";
    return { tools: pages[cursor] ?? [], ...(cursor === "" ? { nextCursor: "p2" } : {}) };
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = (params.arguments ?? {}) as Record<string, any>;
    const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], isError });
    switch (params.name) {
      case "echo":
        return text(`echo: ${args.text}`);
      case "env":
        return text(`${args.name}=${process.env[args.name] ?? "(missing)"}`);
      case "fail":
        return text("failed", true);
      case "slow":
        await new Promise((resolve) => setTimeout(resolve, Number(args.ms ?? 0)));
        return text("done");
      case "crash":
        setTimeout(() => process.exit(1), 10);
        return new Promise(() => {});
      case "pid":
        return text(String(process.pid));
      default:
        throw new Error(`Unknown tool: ${params.name}`);
    }
  });
  await server.connect(new StdioServerTransport());
  if (flags.has("--immortal")) setInterval(() => {}, 1 << 30);
}
