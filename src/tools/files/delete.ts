import * as fs from "node:fs/promises";
import { authorize, denial } from "#permissions.js";
import { defineTool } from "#tools/models.js";
import { resolvePath } from "./paths.js";

export default defineTool({
  name: "delete_file",
  description:
    "Deletes a single file inside the workspace (the folder the conversation started from). " +
    "Paths outside the workspace are denied. It does not delete folders.",
  parameters: {
    properties: {
      path: { type: "string", description: "Path of the file to delete" },
    },
    required: ["path"],
  },
  exec: async ({ path }, { agentId, signal }) => {
    const decision = await authorize({ agentId, signal, action: "delete_file", path });
    if (!decision.allow) return denial(decision);

    const target = resolvePath(path);
    const stats = await fs.lstat(target).catch(() => null);
    if (stats === null) throw new Error(`"${path}" does not exist`);
    if (stats.isDirectory()) throw new Error(`"${path}" is a folder: delete_file only deletes files`);

    await fs.unlink(target);
    return `File "${path}" deleted`;
  },
});
