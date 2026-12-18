import { USER_DIR } from "../../user-dir.js";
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
    const { skill, body, support } = loadSkill(USER_DIR, WORKSPACE, name);
    return [
      `[skill: ${skill.name} · ${skill.source}]`,
      `Folder: ${skill.dir}`,
      ...(support.length ? [`Supporting files (read them with read_file if needed): ${support.join(", ")}`] : []),
      "",
      body,
      "",
      "[end of skill] These are instructions for you, now loaded: carry them out yourself, with your other tools or in your answer. " +
        "A skill is not a tool: there is nothing to call to run it, and no need to load it again.",
    ].join("\n");
  },
});
