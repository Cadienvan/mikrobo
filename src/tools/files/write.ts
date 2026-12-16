import * as fs from "node:fs/promises";
import * as nodePath from "node:path";
import { authorize, denial } from "#permissions.js";
import { defineTool } from "#tools/models.js";
import { resolvePath } from "./paths.js";

export default defineTool({
  name: "write_file",
  description:
    "Writes the whole content of a file, creating it (and its folders) or overwriting it. Outside the workspace the user must approve. " +
    "Use it to create files or rewrite one entirely; use edit_file for small changes.",
  parameters: {
    properties: {
      path: { type: "string", description: "Path of the file to write" },
      content: { type: "string", description: "Full content of the file" },
    },
    required: ["path", "content"],
  },
  exec: async ({ path, content }, { agentId, signal }) => {
    const decision = await authorize({ agentId, signal, action: "write_file", path });
    if (!decision.allow) return denial(decision);

    const target = resolvePath(path);
    const existed = await fs.access(target).then(() => true, () => false);
    await fs.mkdir(nodePath.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
    return `File "${path}" ${existed ? "sovrascritto" : "creato"}`;
  },
});
