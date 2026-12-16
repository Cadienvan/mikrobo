import * as fs from "node:fs/promises";
import { defineTool } from "#tools/models.js";
import { resolvePath } from "./paths.js";
import { withRules } from "../../rules/context.js";
import { RULES_TOOL_NOTE } from "../../rules/rules.js";

const DEFAULT_LIMIT = 500;
const MAX_CHARS = 40_000;

export default defineTool({
  name: "read_file",
  description:
    "Reads a text file (path relative to the workspace). Returns up to 500 lines at a time: " +
    "use offset and limit to read further. " + RULES_TOOL_NOTE,
  parameters: {
    properties: {
      path: { type: "string", description: "Path of the file to read" },
      offset: { type: "integer", description: "First line to read, 1-based (default 1)" },
      limit: { type: "integer", description: "Maximum number of lines to read (default 500)" },
    },
    required: ["path"],
  },
  exec: async ({ path, offset, limit }, { agentId }) => {
    const target = resolvePath(path);
    const lines = (await fs.readFile(target, "utf-8")).split("\n");
    const start = Math.max(1, offset ?? 1);
    const end = Math.min(lines.length, start - 1 + Math.max(1, limit ?? DEFAULT_LIMIT));

    let content = lines.slice(start - 1, end).join("\n");
    if (content.length > MAX_CHARS) content = content.slice(0, MAX_CHARS);

    // Le regole vanno prima del contenuto, così una lettura troncata non le taglia; il rimando a offset resta in fondo.
    const result = end < lines.length
      ? `${content}\n[righe ${start}-${end} di ${lines.length}: usa offset=${end + 1} per continuare]`
      : content;
    return withRules(agentId, target, result);
  },
});
