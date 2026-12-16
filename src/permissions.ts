import * as fs from "node:fs/promises";
import { isNetworkOn } from "#network.js";
import { requestApproval } from "#approvals.js";
import { WORKSPACE, isInside, resolvePath, resolveReal } from "#tools/files/paths.js";

export type PermissionRequest = { agentId: string } & (
  | { action: "write_file" | "edit_file" | "delete_file"; path: string }
  | { action: "run_code"; runner: string; target: string; args: string[] }
  | { action: "bash"; command: string }
);

export type Decision = { allow: true } | { allow: false; reason: string };

type Verdict =
  | Decision
  | { ask: true; title: string; detail: string; allowAlways: boolean };

const alwaysAllowed = new Set<string>();

async function insideWorkspace(path: string, followFinal: boolean): Promise<{ inside: boolean; root: string; real: string }> {
  const root = await fs.realpath(WORKSPACE);
  const real = await resolveReal(resolvePath(path), followFinal);
  return { inside: isInside(root, real), root, real };
}

// Policy: scritture solo nel workspace (fuori, serve l'approvazione dell'utente); cancellazioni solo nel
// workspace (fuori, negate senza appello); codice eseguibile solo dopo approvazione.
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
  }
}

export async function authorize(request: PermissionRequest): Promise<Decision> {
  const verdict = await evaluate(request);
  if (!("ask" in verdict)) return verdict;

  if (alwaysAllowed.has(request.action)) return { allow: true };
  const answer = await requestApproval({ agentId: request.agentId, ...verdict });
  if (answer === "no") return { allow: false, reason: "l'utente ha rifiutato" };
  if (answer === "always") alwaysAllowed.add(request.action);
  return { allow: true };
}

export function denial(decision: Extract<Decision, { allow: false }>): string {
  return `DENY: ${decision.reason}. Operazione negata, non riprovare.`;
}
