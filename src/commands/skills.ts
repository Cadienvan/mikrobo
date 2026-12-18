import { USER_DIR } from "../user-dir.js";
import { WORKSPACE } from "#tools/files/paths.js";
import { listSkills } from "../skills/skills.js";
import { Command } from "./models.js";

export const skills: Command = {
  name: "skills",
  description: "List the available skills and the problems found in their files",
  usage: "/skills",
  details: [
    "skills are folders with a `SKILL.md` (frontmatter `name`, `description` and, optionally, `argument-hint`: what goes after `/name`, shown while typing it), in `skills/` of the user folder (~/.mikrobo, or MIKROBO_HOME) and the project's `.mikrobo/skills/`",
    "on a name clash the project's wins; models load them with `skill_load`",
  ],
  async run() {
    const { skills: found, problems } = listSkills(USER_DIR, WORKSPACE);
    const rows = found.map((s) => `- \`/${s.name}${s.argumentHint ? ` ${s.argumentHint}` : ""}\` · ${s.source} · ${s.description.replace(/\s+/g, " ")}`);
    const issues = problems.map((p) => `- ${p}`);
    if (!rows.length && !issues.length) return "No skills. Create one in `.mikrobo/skills/<name>/SKILL.md`.";
    return [...(rows.length ? [`Available skills:`, ...rows] : ["No valid skills."]), ...(issues.length ? ["", "Problems:", ...issues] : [])].join("\n");
  },
};
