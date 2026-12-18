import * as fs from "node:fs/promises";
import { authorize, denial } from "#permissions.js";
import { defineTool } from "#tools/models.js";
import { USER_DIR } from "../../user-dir.js";
import { createSkill, projectSkillsDir, userSkillsDir } from "../../skills/skills.js";
import { WORKSPACE, isInside, resolvePath, resolveReal } from "../files/paths.js";

export default defineTool({
  name: "skill_create",
  description:
    "Creates a skill: reusable instructions for a kind of task, which skill_load loads later. " +
    "Only for a skill that does not exist yet: to change an existing one use skill_update, to remove one skill_delete. " +
    "Always use this to make a skill: a skill is a folder with one SKILL.md file, never a script or any other file, and this writes it in the right place and format. " +
    "The user must approve it. The skill is available at once, and appears in the list of skills with its description.",
  parameters: {
    properties: {
      name: { type: "string", description: "Lowercase letters, digits and hyphens, e.g. release-notes" },
      description: { type: "string", description: "One line, up to 200 characters, saying when to use the skill: it is all the model sees in the list" },
      instructions: { type: "string", description: "What to do when the skill is loaded, in Markdown: steps, rules, examples" },
      argument_hint: { type: "string", description: "Optional: what the user writes after /name to invoke it, e.g. \"<file> [--dry-run]\". Shown while typing the command; only when the skill takes input" },
      scope: { type: "string", enum: ["project", "user"], description: "project (default): only in this workspace; user: in every workspace" },
    },
    required: ["name", "description", "instructions"],
  },
  exec: async ({ name, description, instructions, argument_hint, scope }, { agentId, signal }) => {
    const where = scope === "user" ? "user" : "project";
    const decision = await authorize({ agentId, signal, action: "skill_create", name, scope: where, description });
    if (!decision.allow) return denial(decision);

    const root = where === "user" ? userSkillsDir(USER_DIR) : projectSkillsDir(WORKSPACE);
    if (where === "project" && !isInside(await fs.realpath(WORKSPACE), await resolveReal(resolvePath(root), true))) {
      return "The project's .mikrobo folder leads outside the workspace: the skill was not created";
    }
    const file = createSkill(root, { name, description, instructions, ...(typeof argument_hint === "string" ? { argumentHint: argument_hint } : {}) });
    return `Skill "${name.trim()}" created (${where}): ${file}. It is in the list of skills now: load it with skill_load.`;
  },
});
