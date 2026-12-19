import * as fs from "node:fs/promises";
import { defineTool } from "#tools/models.js";
import { authorize, denial } from "#permissions.js";
import * as nodePath from "node:path";
import { USER_DIR } from "../../user-dir.js";
import { assertInsideWorkspace, assertNotUserFolder, resolvePath } from "./paths.js";
import { withRules } from "../../rules/context.js";
import { RULES_TOOL_NOTE } from "../../rules/rules.js";

const IGNORED = new Set(["node_modules", ".git"]);
const MAX_ENTRIES = 300;
const DEFAULT_DEPTH = 3;

async function walk(dir: string, prefix: string, depth: number, out: string[]): Promise<void> {
  const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (out.length >= MAX_ENTRIES) return;
    if (IGNORED.has(entry.name) || nodePath.join(dir, entry.name) === USER_DIR) continue; // MIKROBO's own folder, when the workspace contains it
    const name = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      out.push(`${name}/`);
      if (depth > 1) await walk(`${dir}/${entry.name}`, `${name}/`, depth - 1, out);
    } else {
      out.push(name);
    }
  }
}

export default defineTool({
  name: "list_files",
  description:
    "Lists files and folders (folders end with /) under a path, recursively up to a depth. " +
    "node_modules and .git are skipped. Outside the workspace the user must approve. " + RULES_TOOL_NOTE,
  parameters: {
    properties: {
      path: { type: "string", description: "Folder to list (default: the workspace root)" },
      depth: { type: "integer", description: "How many folder levels to descend (default 3)" },
    },
  },
  exec: async ({ path = ".", depth = DEFAULT_DEPTH }, { agentId, signal }) => {
    const out: string[] = [];
    const target = resolvePath(path);
    await assertInsideWorkspace(target);
    await assertNotUserFolder(target);
    const decision = await authorize({ agentId, signal, action: "read", tool: "list_files", path });
    if (!decision.allow) return denial(decision);
    await walk(target, "", Math.max(1, depth), out);
    if (!out.length) return withRules(agentId, target, "Empty folder");
    const listing = out.length >= MAX_ENTRIES ? `${out.join("\n")}\n[listing truncated to ${MAX_ENTRIES} entries]` : out.join("\n");
    return withRules(agentId, target, listing);
  },
});
