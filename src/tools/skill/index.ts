import { ROOT_DIR } from "#agents/constants.js";
import { defineTool } from "#tools/models.js";
import { WORKSPACE } from "../files/paths.js";
import { loadSkill } from "../../skills/skills.js";

export default defineTool({
  name: "skill_load",
  description:
    "Loads a skill: reusable instructions for a kind of task. The available skills and their descriptions are listed " +
    "in the system prompt: call this when the task matches one, then follow what it says. " +
    "The result includes the skill folder and its supporting files, which you can read with read_file.",
  parameters: {
    properties: {
      name: { type: "string", description: "Name of the skill, as in the list of available skills" },
    },
    required: ["name"],
  },
  exec: async ({ name }) => {
    const { skill, body, support } = loadSkill(ROOT_DIR, WORKSPACE, name);
    return [
      `[skill: ${skill.name} · ${skill.source}]`,
      `Cartella: ${skill.dir}`,
      ...(support.length ? [`File di supporto (leggili con read_file se servono): ${support.join(", ")}`] : []),
      "",
      body,
    ].join("\n");
  },
});
