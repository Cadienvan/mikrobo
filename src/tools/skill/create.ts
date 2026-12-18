import * as fs from "node:fs/promises";
import * as path from "node:path";
import { authorize, denial } from "#permissions.js";
import { defineTool } from "#tools/models.js";
import { USER_DIR } from "../../user-dir.js";
import { checkSupportFiles, createSkill, projectSkillsDir, userSkillsDir } from "../../skills/skills.js";
import { WORKSPACE, isInside, resolvePath, resolveReal } from "../files/paths.js";

export default defineTool({
  name: "skill_create",
  description:
    "Creates a skill: reusable instructions for a kind of task, which skill_load loads later. " +
    "Only for a skill that does not exist yet: to change an existing one use skill_update, to remove one skill_delete. " +
    "Always use this to make a skill: it writes the skill folder in the right place and format. " +
    "A skill is a folder with a SKILL.md (the instructions) and, when the task needs them, supporting files such as scripts or templates: " +
    "pass them here with file_paths and file_contents, all in the same call, and write their real, complete content. " +
    "In the instructions, name those files by their path relative to the skill folder (e.g. \"run python3 roll.py\"): " +
    "skill_load gives the folder when the skill is used. " +
    "The user must approve it. The skill is available at once, and appears in the list of skills with its description.",
  parameters: {
    properties: {
      name: { type: "string", description: "Lowercase letters, digits and hyphens, e.g. release-notes" },
      description: { type: "string", description: "One line, up to 200 characters, saying when to use the skill: it is all the model sees in the list" },
      instructions: { type: "string", description: "What to do when the skill is loaded, in Markdown: steps, rules, examples" },
      file_paths: { type: "array", items: { type: "string" }, description: "Optional: supporting files to write in the skill folder, relative to it (e.g. roll.py, scripts/build.sh)" },
      file_contents: { type: "array", items: { type: "string" }, description: "The full content of each file in file_paths, same length and order" },
      argument_hint: { type: "string", description: "Optional: what the user writes after /name to invoke it, e.g. \"<file> [--dry-run]\". Shown while typing the command; only when the skill takes input" },
      scope: { type: "string", enum: ["project", "user"], description: "project (default): only in this workspace; user: in every workspace" },
    },
    required: ["name", "description", "instructions"],
  },
  exec: async ({ name, description, instructions, file_paths, file_contents, argument_hint, scope }, { agentId, signal }) => {
    const paths = file_paths ?? [];
    const contents = file_contents ?? [];
    if (paths.length !== contents.length) {
      throw new Error(`file_paths has ${paths.length} entries and file_contents ${contents.length}: give one content for each path, in the same order`);
    }
    const files = checkSupportFiles(paths.map((path, i) => ({ path, content: contents[i] })));
    const where = scope === "user" ? "user" : "project";
    const decision = await authorize({ agentId, signal, action: "skill_create", name, scope: where, description, instructions, files });
    if (!decision.allow) return denial(decision);

    const root = where === "user" ? userSkillsDir(USER_DIR) : projectSkillsDir(WORKSPACE);
    if (where === "project" && !isInside(await fs.realpath(WORKSPACE), await resolveReal(resolvePath(root), true))) {
      return "The project's .mikrobo folder leads outside the workspace: the skill was not created";
    }
    const file = createSkill(root, { name, description, instructions, files, ...(typeof argument_hint === "string" ? { argumentHint: argument_hint } : {}) });
    return [
      `Skill "${name.trim()}" created (${where}): ${file}.`,
      `Folder: ${path.dirname(file)}`,
      ...(files.length ? [`Supporting files: ${files.map((f) => f.path).join(", ")}`] : []),
      "It is in the list of skills now: load it with skill_load.",
    ].join("\n");
  },
});
