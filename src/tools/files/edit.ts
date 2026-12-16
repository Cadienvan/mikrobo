import * as fs from "node:fs/promises";
import * as nodePath from "node:path";
import { authorize, denial } from "#permissions.js";
import { defineTool } from "#tools/models.js";
import { resolvePath } from "./paths.js";
import { withRules } from "../../rules/context.js";
import { RULES_TOOL_NOTE } from "../../rules/rules.js";

export default defineTool({
  name: "edit_file",
  description:
    "Edits a text file by replacing old_text with new_text. old_text must appear exactly once in the file: " +
    "include enough surrounding lines to make it unique. To create a new file, leave old_text empty " +
    "and pass the whole content as new_text. Outside the workspace the user must approve. " + RULES_TOOL_NOTE,
  parameters: {
    properties: {
      path: { type: "string", description: "Path of the file to edit or create" },
      old_text: { type: "string", description: "Exact text to replace (empty to create a new file)" },
      new_text: { type: "string", description: "Replacement text, or the content of the new file" },
    },
    required: ["path", "new_text"],
  },
  exec: async ({ path, old_text = "", new_text }, { agentId, signal }) => {
    const decision = await authorize({ agentId, signal, action: "edit_file", path });
    if (!decision.allow) return denial(decision);

    const target = resolvePath(path);

    if (old_text === "") {
      const exists = await fs.access(target).then(() => true, () => false);
      if (exists) throw new Error(`"${path}" esiste già: passa old_text per modificarlo`);
      await fs.mkdir(nodePath.dirname(target), { recursive: true });
      await fs.writeFile(target, new_text);
      return withRules(agentId, target, `File "${path}" creato`);
    }

    const text = await fs.readFile(target, "utf-8");
    const index = text.indexOf(old_text);
    if (index === -1) throw new Error(`old_text non trovato in "${path}"`);
    if (text.indexOf(old_text, index + 1) !== -1) {
      throw new Error(`old_text compare più volte in "${path}": aggiungi righe di contesto per renderlo univoco`);
    }

    await fs.writeFile(target, text.slice(0, index) + new_text + text.slice(index + old_text.length));
    return withRules(agentId, target, `File "${path}" modificato`);
  },
});
