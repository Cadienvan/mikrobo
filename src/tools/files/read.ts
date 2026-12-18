import * as fs from "node:fs/promises";
import { defineTool } from "#tools/models.js";
import { authorize, denial } from "#permissions.js";
import { assertNotUserFolder, resolvePath } from "./paths.js";
import { withRules } from "../../rules/context.js";
import { RULES_TOOL_NOTE } from "../../rules/rules.js";

const DEFAULT_LIMIT = 500;
const MAX_CHARS = 40_000;

export default defineTool({
  name: "read_file",
  description:
    "Reads a text file (path relative to the workspace; outside it the user must approve). Returns up to 500 lines at a time: " +
    "use offset and limit to read further. " + RULES_TOOL_NOTE,
  parameters: {
    properties: {
      path: { type: "string", description: "Path of the file to read" },
      offset: { type: "integer", description: "First line to read, 1-based (default 1)" },
      limit: { type: "integer", description: "Maximum number of lines to read (default 500)" },
    },
    required: ["path"],
  },
  exec: async ({ path, offset, limit }, { agentId, signal }) => {
    const target = resolvePath(path);
    await assertNotUserFolder(target);
    const decision = await authorize({ agentId, signal, action: "read", tool: "read_file", path });
    if (!decision.allow) return denial(decision);
    const lines = (await fs.readFile(target, "utf-8")).split("\n");
    const start = Math.max(1, offset ?? 1);
    const end = Math.min(lines.length, start - 1 + Math.max(1, limit ?? DEFAULT_LIMIT));

    let content = lines.slice(start - 1, end).join("\n");
    if (content.length > MAX_CHARS) content = content.slice(0, MAX_CHARS);

    // Rules go before the content, so a truncated read does not cut them; the pointer to offset stays at the end.
    const result = end < lines.length
      ? `${content}\n[lines ${start}-${end} of ${lines.length}: use offset=${end + 1} to continue]`
      : content;
    return withRules(agentId, target, result);
  },
});
