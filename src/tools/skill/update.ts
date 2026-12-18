import { authorize, denial } from "#permissions.js";
import { defineTool } from "#tools/models.js";
import { USER_DIR } from "../../user-dir.js";
import { findSkill, planSkillUpdate, writeSkillUpdate } from "../../skills/skills.js";
import { projectSkillOutside } from "./project-root.js";
import { WORKSPACE } from "../files/paths.js";

export default defineTool({
  name: "skill_update",
  description:
    "Changes an existing skill: its description, its instructions, or both. Use this, never skill_create, when the user asks to change, fix, extend or improve a skill. " +
    "To change one part of the instructions give old_text (copied exactly from the skill, as skill_load shows it) and new_text; " +
    "to rewrite them all give instructions. The user must approve the change, which applies at once.",
  parameters: {
    properties: {
      name: { type: "string", description: "Name of the skill, as in the list of available skills" },
      old_text: { type: "string", description: "Exact text of the instructions to replace: it must appear once" },
      new_text: { type: "string", description: "What replaces old_text (empty to remove it)" },
      instructions: { type: "string", description: "The whole new instructions, in Markdown: only to rewrite them all, instead of old_text and new_text" },
      description: { type: "string", description: "New one-line description, up to 200 characters: only if it changes" },
      argument_hint: { type: "string", description: "New hint of what the user writes after /name, e.g. \"<file> [--dry-run]\"; empty to remove it. Only if it changes" },
    },
    required: ["name"],
  },
  exec: async ({ name, old_text, new_text, instructions, description, argument_hint }, { agentId, signal }) => {
    const skill = findSkill(USER_DIR, WORKSPACE, name);
    if (await projectSkillOutside(skill)) return `The project's .mikrobo folder leads outside the workspace: the skill was not changed`;
    const text = (value: unknown) => (typeof value === "string" ? value : undefined);
    const plan = planSkillUpdate(skill, {
      description: text(description),
      argumentHint: text(argument_hint),
      instructions: text(instructions),
      oldText: text(old_text),
      newText: text(new_text) ?? (text(old_text) !== undefined ? "" : undefined),
    });
    const decision = await authorize({ agentId, signal, action: "skill_update", name: skill.name, scope: skill.source, file: skill.file, content: plan.content });
    if (!decision.allow) return denial(decision);
    writeSkillUpdate(skill, plan);
    return `Skill "${skill.name}" updated (${skill.source}): ${skill.file}. The change applies from the next skill_load.`;
  },
});
