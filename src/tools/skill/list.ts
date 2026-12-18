import { USER_DIR } from "../../user-dir.js";
import { defineTool } from "#tools/models.js";
import { WORKSPACE } from "../files/paths.js";
import { listSkills } from "../../skills/skills.js";

export default defineTool({
  name: "skill_list",
  description:
    "Lists the skills that exist now, user and project, with their scope, description and folder, and any skill folder that is broken. " +
    "Use it when the user asks which skills there are, or before changing or deleting several of them (e.g. \"delete all my skills\"): " +
    "it reads the folders again, so it is up to date even after skill_create or skill_delete.",
  parameters: { properties: {} },
  exec: async () => {
    const { skills, problems } = listSkills(USER_DIR, WORKSPACE);
    const lines = skills.length
      ? [`${skills.length} skill${skills.length === 1 ? "" : "s"}:`, ...skills.map((s) => `- ${s.name} · ${s.source} · ${s.description}\n  folder: ${s.dir}`)]
      : ["No skills."];
    if (problems.length) lines.push("", "Problems:", ...problems.map((p) => `- ${p}`));
    return lines.join("\n");
  },
});
