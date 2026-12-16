import { ROOT_DIR } from "#agents/constants.js";
import { WORKSPACE } from "#tools/files/paths.js";
import { listSkills } from "../skills/skills.js";
import { Command } from "./models.js";

export const skills: Command = {
  name: "skills",
  description: "Elenca le skill disponibili e i problemi trovati nei loro file",
  usage: "/skills",
  details: [
    "le skill sono cartelle con un `SKILL.md` (frontmatter `name` e `description`), in `skills/` dell'installazione e in `.mikrobo/skills/` del progetto",
    "a parità di nome vince quella del progetto; i modelli le caricano con `skill_load`",
  ],
  async run() {
    const { skills: found, problems } = listSkills(ROOT_DIR, WORKSPACE);
    const rows = found.map((s) => `- \`${s.name}\` · ${s.source} · ${s.description.replace(/\s+/g, " ")}`);
    const issues = problems.map((p) => `- ${p}`);
    if (!rows.length && !issues.length) return "Nessuna skill. Creane una in `.mikrobo/skills/<nome>/SKILL.md`.";
    return [...(rows.length ? [`Skill disponibili:`, ...rows] : ["Nessuna skill valida."]), ...(issues.length ? ["", "Problemi:", ...issues] : [])].join("\n");
  },
};
