import * as fs from "node:fs/promises";
import * as nodePath from "node:path";
import { authorize, denial } from "#permissions.js";
import { defineTool } from "#tools/models.js";
import { applyEdits } from "./apply-edits.js";
import { resolvePath } from "./paths.js";
import { withRules } from "../../rules/context.js";
import { RULES_TOOL_NOTE } from "../../rules/rules.js";

export default defineTool({
  name: "edit_file",
  description:
    "Edits a text file by replacing old_text with new_text. old_text must appear exactly once in the file: " +
    "include enough surrounding lines to make it unique. To create a new file, leave old_text empty " +
    "and pass the whole content as new_text. To make several changes to the same file in one call, pass old_texts and new_texts " +
    "(same length, applied in order, all or nothing) instead of old_text and new_text. Outside the workspace the user must approve. " + RULES_TOOL_NOTE,
  parameters: {
    properties: {
      path: { type: "string", description: "Path of the file to edit or create" },
      old_text: { type: "string", description: "Exact text to replace (empty to create a new file)" },
      new_text: { type: "string", description: "Replacement text, or the content of the new file" },
      old_texts: { type: "array", items: { type: "string" }, description: "Several exact texts to replace, each unique at the moment it is applied" },
      new_texts: { type: "array", items: { type: "string" }, description: "Replacements for old_texts, same length and order" },
    },
    required: ["path"],
  },
  exec: async ({ path, old_text = "", new_text, old_texts, new_texts }, { agentId, signal }) => {
    const multi = old_texts !== undefined || new_texts !== undefined;
    if (multi && (old_text !== "" || new_text !== undefined)) throw new Error("Usa old_text/new_text oppure old_texts/new_texts, non entrambi");
    if (!multi && new_text === undefined) throw new Error("new_text mancante");

    const decision = await authorize({ agentId, signal, action: "edit_file", path });
    if (!decision.allow) return denial(decision);

    const target = resolvePath(path);

    if (multi) {
      const text = await fs.readFile(target, "utf-8");
      await fs.writeFile(target, applyEdits(text, old_texts ?? [], new_texts ?? [], path));
      return withRules(agentId, target, `File "${path}" modificato (${old_texts?.length} modifiche)`);
    }

    if (old_text === "") {
      const exists = await fs.access(target).then(() => true, () => false);
      if (exists) throw new Error(`"${path}" esiste già: passa old_text per modificarlo`);
      await fs.mkdir(nodePath.dirname(target), { recursive: true });
      await fs.writeFile(target, new_text as string);
      return withRules(agentId, target, `File "${path}" creato`);
    }

    const text = await fs.readFile(target, "utf-8");
    await fs.writeFile(target, applyEdits(text, [old_text], [new_text!], path));
    return withRules(agentId, target, `File "${path}" modificato`);
  },
});
