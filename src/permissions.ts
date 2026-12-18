import * as fs from "node:fs/promises";
import { isNetworkOn } from "#network.js";
import { current, type AutoMode } from "./conversation.js";
import { emit } from "./agents/activity.js";
import { requestApproval } from "#approvals.js";
import type { SupportFile } from "./skills/skills.js";
import { WORKSPACE, isInside, isUserFolder, resolvePath, resolveReal } from "#tools/files/paths.js";

export type PermissionRequest = { agentId: string; signal: AbortSignal } & (
  | { action: "read"; tool: string; path: string }
  | { action: "write_file" | "edit_file" | "delete_file"; path: string }
  | { action: "run_code"; runner: string; target: string; args: string[] }
  | { action: "bash"; command: string }
  | { action: "unsandboxed"; command: string; reason: string }
  | { action: "web_fetch"; url: string; host: string }
  | { action: "skill_create"; name: string; scope: "project" | "user"; description: string; instructions?: string; files?: SupportFile[] }
  | { action: "skill_update"; name: string; scope: "project" | "user"; file: string; content: string }
  | { action: "skill_delete"; name: string; scope: "project" | "user"; folder: string }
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

// Policy: reads only in the workspace (outside, the user's approval is needed); writes only in the workspace (outside, the user's approval is needed); deletions only in the
// workspace (outside, denied with no appeal); executable code only after approval;
// web pages only after the domain is approved, regardless of the commands' network setting.
async function evaluate(request: PermissionRequest): Promise<Verdict> {
  // MIKROBO's own folder (API keys, settings) is never changed by a tool, not even with the user's approval.
  if ("path" in request && (await isUserFolder(resolvePath(request.path), request.action !== "delete_file"))) {
    return { allow: false, reason: "that is MIKROBO's own folder (settings, API keys, history)" };
  }
  switch (request.action) {
    case "read": {
      const { inside, root, real } = await insideWorkspace(request.path, true);
      return inside || real === root
        ? { allow: true }
        : { ask: true, title: "read outside the workspace", detail: `${request.tool}: ${real}`, allowAlways: false };
    }
    case "write_file":
    case "edit_file": {
      const { inside, real } = await insideWorkspace(request.path, true);
      return inside
        ? { allow: true }
        : { ask: true, title: `modify a file outside the workspace`, detail: `${request.action}: ${real}`, allowAlways: false };
    }
    case "delete_file": {
      const { inside, root } = await insideWorkspace(request.path, false);
      return inside ? { allow: true } : { allow: false, reason: `"${request.path}" is outside the workspace (${root})` };
    }
    case "run_code":
      return {
        ask: true,
        title: "run code",
        detail: `${[request.runner, request.target, ...request.args].join(" ")}\nnetwork: ${isNetworkOn() ? "ON" : "off"}`,
        allowAlways: true,
      };
    case "bash":
      return {
        ask: true,
        title: "run a shell command",
        detail: `${request.command}\nnetwork: ${isNetworkOn() ? "ON" : "off"}`,
        allowAlways: false,
      };
    case "unsandboxed":
      return {
        ask: true,
        title: "run a command OUTSIDE the sandbox",
        detail: `${request.command}\nreason: ${request.reason}\nnot sandboxed: any file, network ON, your full environment`,
        allowAlways: false,
      };
    case "web_fetch":
      return { ask: true, title: `read a page from ${request.host}`, detail: request.url, allowAlways: true };
    case "skill_create":
      return {
        ask: true,
        title: `create the ${request.scope} skill "${request.name}"`,
        detail: [
          request.description,
          "Skills are instructions the model follows whenever it loads them.",
          ...(request.instructions !== undefined ? ["", "SKILL.md:", request.instructions] : []),
          ...(request.files ?? []).flatMap((file) => ["", `${file.path}:`, file.content]),
        ].join("\n"),
        allowAlways: false,
      };
    case "skill_update":
      return { ask: true, title: `update the ${request.scope} skill "${request.name}"`, detail: `${request.file}\n\n${request.content}`, allowAlways: false };
    case "skill_delete":
      return { ask: true, title: `delete the ${request.scope} skill "${request.name}"`, detail: `${request.folder} and everything in it`, allowAlways: false };
    case "mcp": {
      const args = JSON.stringify(request.args ?? {}, null, 2);
      const detail = args.length > MCP_DETAIL_CHARS ? `${args.slice(0, MCP_DETAIL_CHARS)}\n[…]` : args;
      return { ask: true, title: `call the MCP tool ${request.server}: ${request.tool}`, detail, allowAlways: true };
    }
  }
}

// What an "always" covers: the action, or for web pages the single domain, or for MCP a single tool of a server.
const alwaysKey = (request: PermissionRequest): string =>
  request.action === "web_fetch"
    ? `web_fetch:${request.host}`
    : request.action === "mcp"
      ? `mcp:${request.server}:${request.tool}`
      : request.action;

// What each auto mode approves without asking. "read": what only reads (files outside the workspace, web pages).
// "yolo": also what writes or runs, in the sandbox. Leaving the sandbox always asks: it is the one net left.
const READ_ONLY = new Set<PermissionRequest["action"]>(["read", "web_fetch"]);
export function autoApproves(mode: AutoMode, action: PermissionRequest["action"]): boolean {
  if (mode === "yolo") return action !== "unsandboxed";
  return mode === "read" && READ_ONLY.has(action);
}

export async function authorize(request: PermissionRequest): Promise<Decision> {
  const verdict = await evaluate(request);
  request.signal.throwIfAborted();
  if (!("ask" in verdict)) return verdict;

  const { alwaysAllowed, autoMode } = current();
  if (alwaysAllowed.has(alwaysKey(request))) return { allow: true };
  if (autoApproves(autoMode, request.action)) {
    emit(request.agentId, "approval", `auto-approved (${autoMode === "yolo" ? "/auto yolo" : "/auto"}): ${verdict.title}`);
    return { allow: true };
  }
  const answer = await requestApproval({ agentId: request.agentId, ...verdict });
  request.signal.throwIfAborted(); // Stop closes the request with a "no" that is not a user denial
  if (answer === "no") return { allow: false, reason: "the user denied it" };
  if (answer === "always") alwaysAllowed.add(alwaysKey(request));
  return { allow: true };
}

export function denial(decision: Extract<Decision, { allow: false }>): string {
  return `DENY: ${decision.reason}. Operation denied, do not retry.`;
}
