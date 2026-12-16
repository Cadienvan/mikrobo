import * as fs from "node:fs/promises";
import { isNetworkOn } from "#network.js";
import { current } from "./conversation.js";
import { requestApproval } from "#approvals.js";
import { WORKSPACE, isInside, resolvePath, resolveReal } from "#tools/files/paths.js";

export type PermissionRequest = { agentId: string; signal: AbortSignal } & (
  | { action: "write_file" | "edit_file" | "delete_file"; path: string }
  | { action: "run_code"; runner: string; target: string; args: string[] }
  | { action: "bash"; command: string }
  | { action: "web_fetch"; url: string; host: string }
  | { action: "mcp"; server: string; tool: string; args: Record<string, unknown> }
);

const MCP_DETAIL_CHARS = 1500;

export type Decision = { allow: true } | { allow: false; reason: string };

type Verdict =
  | Decision
  | { ask: true; title: string; detail: string; allowAlways: boolean };

async function insideWorkspace(path: string, followFinal: boolean): Promise<{ inside: boolean; root: string; real: string }> {
  const root = await fs.realpath(WORKSPACE);
  const real = await resolveReal(resolvePath(path), followFinal);
  return { inside: isInside(root, real), root, real };
}

// Policy: scritture solo nel workspace (fuori, serve l'approvazione dell'utente); cancellazioni solo nel
// workspace (fuori, negate senza appello); codice eseguibile solo dopo approvazione;
// pagine web solo dopo approvazione del dominio, indipendentemente dalla rete dei comandi.
async function evaluate(request: PermissionRequest): Promise<Verdict> {
  switch (request.action) {
    case "write_file":
    case "edit_file": {
      const { inside, real } = await insideWorkspace(request.path, true);
      return inside
        ? { allow: true }
        : { ask: true, title: `modificare un file fuori dalla cartella di lavoro`, detail: `${request.action}: ${real}`, allowAlways: false };
    }
    case "delete_file": {
      const { inside, root } = await insideWorkspace(request.path, false);
      return inside ? { allow: true } : { allow: false, reason: `"${request.path}" è fuori dalla cartella di lavoro (${root})` };
    }
    case "run_code":
      return {
        ask: true,
        title: "eseguire codice",
        detail: `${[request.runner, request.target, ...request.args].join(" ")}\nrete: ${isNetworkOn() ? "ATTIVA" : "disattivata"}`,
        allowAlways: true,
      };
    case "bash":
      return {
        ask: true,
        title: "eseguire un comando shell",
        detail: `${request.command}\nrete: ${isNetworkOn() ? "ATTIVA" : "disattivata"}`,
        allowAlways: false,
      };
    case "web_fetch":
      return { ask: true, title: `leggere una pagina di ${request.host}`, detail: request.url, allowAlways: true };
    case "mcp": {
      const args = JSON.stringify(request.args ?? {}, null, 2);
      const detail = args.length > MCP_DETAIL_CHARS ? `${args.slice(0, MCP_DETAIL_CHARS)}\n[…]` : args;
      return { ask: true, title: `chiamare il tool MCP ${request.server}: ${request.tool}`, detail, allowAlways: true };
    }
  }
}

// Ciò che copre un "sempre": l'azione, o per le pagine web il singolo dominio, o per MCP il singolo tool di un server.
const alwaysKey = (request: PermissionRequest): string =>
  request.action === "web_fetch"
    ? `web_fetch:${request.host}`
    : request.action === "mcp"
      ? `mcp:${request.server}:${request.tool}`
      : request.action;

export async function authorize(request: PermissionRequest): Promise<Decision> {
  const verdict = await evaluate(request);
  request.signal.throwIfAborted();
  if (!("ask" in verdict)) return verdict;

  const { alwaysAllowed } = current();
  if (alwaysAllowed.has(alwaysKey(request))) return { allow: true };
  const answer = await requestApproval({ agentId: request.agentId, ...verdict });
  request.signal.throwIfAborted(); // lo Stop chiude la richiesta con un "no" che non è un rifiuto dell'utente
  if (answer === "no") return { allow: false, reason: "l'utente ha rifiutato" };
  if (answer === "always") alwaysAllowed.add(alwaysKey(request));
  return { allow: true };
}

export function denial(decision: Extract<Decision, { allow: false }>): string {
  return `DENY: ${decision.reason}. Operazione negata, non riprovare.`;
}
