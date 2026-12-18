import { authorize, denial } from "#permissions.js";
import { defineTool } from "#tools/models.js";
import { USER_DIR } from "../../user-dir.js";
import { deleteSkill, findSkill } from "../../skills/skills.js";
import { projectSkillOutside } from "./project-root.js";
import { WORKSPACE } from "../files/paths.js";

export default defineTool({
  name: "skill_delete",
  description:
    "Deletes an existing skill, with its folder and supporting files. Use it only when the user asks to remove a skill. The user must approve it.",
  parameters: {
    properties: {
      name: { type: "string", description: "Name of the skill, as in the list of available skills" },
    },
    required: ["name"],
  },
  exec: async ({ name }, { agentId, signal }) => {
    const skill = findSkill(USER_DIR, WORKSPACE, name);
    if (await projectSkillOutside(skill)) return `The project's .mikrobo folder leads outside the workspace: the skill was not deleted`;
    const decision = await authorize({ agentId, signal, action: "skill_delete", name: skill.name, scope: skill.source, folder: skill.dir });
    if (!decision.allow) return denial(decision);
    deleteSkill(skill);
    return `Skill "${skill.name}" deleted (${skill.source}): ${skill.dir} was removed.`;
  },
});
