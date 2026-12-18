export type ToolKind = "terminal" | "edit" | "write" | "delete" | "read" | "search" | "web" | "agent" | "question" | "other";

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);
const str = (value: unknown) => (value === undefined || value === null ? "" : String(value));

export function describeTool(name: string, a: Record<string, unknown>): string {
  switch (name) {
    case "edit_file":
      if (Array.isArray(a.old_texts)) return `Edit ${str(a.path)} (${a.old_texts.length} edits)`;
      return a.old_text ? `Edit ${str(a.path)}` : `Create ${str(a.path)}`;
    case "write_file": return `Write ${str(a.path)}`;
    case "delete_file": return `Delete ${str(a.path)}`;
    case "read_file": return `Read ${str(a.path)}`;
    case "search_files": return `Search ${clip(str(a.pattern), 60)}${a.path ? ` in ${str(a.path)}` : ""}`;
    case "list_files": return `List ${str(a.path) || "."}`;
    case "bash": return `Bash: ${clip(str(a.command).replace(/\s+/g, " "), 70)}`;
    case "run_code": return `Run ${str(a.runner)} ${str(a.target)}`;
    case "agent_spawn": return `Spawn agent${a.tier ? ` (${str(a.tier)})` : ""}`;
    case "agent_send": return `Message → ${str(a.to)}`;
    case "agent_reopen": return `Reopen ${str(a.id)}`;
    case "agent_kill": return `Stop ${str(a.id)}`;
    case "agent_list": return "List agents";
    case "session_send": return `Message → session ${str(a.to)}${a.end ? " (end)" : ""}`;
    case "session_list": return "List sessions";
    case "skill_create": return `Create skill ${str(a.name)}`;
    case "skill_update": return `Update skill ${str(a.name)}`;
    case "skill_delete": return `Delete skill ${str(a.name)}`;
    case "skill_list": return "List skills";
    case "web_fetch": return `Web: ${clip(str(a.url), 90)}`;
    case "question": return `Question: ${clip(str(a.text), 90)}`;
    case "sleep": return `Sleep ${str(a.seconds)}s`;
    default: return name;
  }
}

export function toolKind(name: string): ToolKind {
  if (name === "bash" || name === "run_code") return "terminal";
  if (name === "edit_file") return "edit";
  if (name === "write_file") return "write";
  if (name === "delete_file") return "delete";
  if (name === "read_file" || name === "list_files") return "read";
  if (name === "search_files") return "search";
  if (name === "web_fetch") return "web";
  if (name.startsWith("agent_") || name.startsWith("session_")) return "agent";
  if (name === "question") return "question";
  return "other";
}

// The first line of a bash/run_code result (src/sandbox.ts): "exit code: 0", "exit code: timeout (over 60s)", "exit code: error".
export function bashExit(result: string | null | undefined): { code: string; ok: boolean } | null {
  const m = /^exit code: (\S+)/.exec(result ?? "");
  if (!m) return null;
  return { code: m[1], ok: m[1] === "0" };
}
