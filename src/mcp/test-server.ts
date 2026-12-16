// Server MCP finto, solo per i test di client.test.ts: parla stdio con l'SDK a basso livello.
// Argomenti: --hang (non risponde mai), --hang-list (si connette ma non elenca i tool), --exit (esce subito scrivendo su stderr),
// --immortal (resta vivo anche senza stdin).
import * as fs from "node:fs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const flags = new Set(process.argv.slice(2));
if (process.env.START_LOG) fs.appendFileSync(process.env.START_LOG, `${process.pid}\n`); // un avvio, una riga con il pid: i test contano e controllano i processi
if (flags.has("--exit")) {
  console.error("errore di avvio del server finto");
  process.exit(3);
}
if (flags.has("--hang")) setInterval(() => {}, 1 << 30);
else {
  const schema = (properties: Record<string, unknown> = {}) => ({ type: "object" as const, properties });
  const pages: Record<string, { name: string; description: string; inputSchema: ReturnType<typeof schema> }[]> = {
    "": [
      { name: "echo", description: "Ripete il testo", inputSchema: schema({ text: { type: "string" } }) },
      { name: "env", description: "Valore di una variabile d'ambiente", inputSchema: schema({ name: { type: "string" } }) },
      { name: "fail", description: "Restituisce un errore", inputSchema: schema() },
    ],
    p2: [
      { name: "slow", description: "Aspetta", inputSchema: schema({ ms: { type: "number" } }) },
      { name: "crash", description: "Termina il processo", inputSchema: schema() },
      { name: "pid", description: "Pid del processo", inputSchema: schema() },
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
        return text(`${args.name}=${process.env[args.name] ?? "(assente)"}`);
      case "fail":
        return text("fallito", true);
      case "slow":
        await new Promise((resolve) => setTimeout(resolve, Number(args.ms ?? 0)));
        return text("finito");
      case "crash":
        setTimeout(() => process.exit(1), 10);
        return new Promise(() => {});
      case "pid":
        return text(String(process.pid));
      default:
        throw new Error(`Tool sconosciuto: ${params.name}`);
    }
  });
  await server.connect(new StdioServerTransport());
  if (flags.has("--immortal")) setInterval(() => {}, 1 << 30);
}
