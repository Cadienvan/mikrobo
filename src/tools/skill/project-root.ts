import * as fs from "node:fs/promises";
import type { Skill } from "../../skills/skills.js";
import { WORKSPACE, isInside, resolveReal } from "../files/paths.js";

// A project skill is changed only if its folder really is inside the workspace: .mikrobo may be a link elsewhere.
export async function projectSkillOutside(skill: Skill): Promise<boolean> {
  if (skill.source !== "project") return false;
  return !isInside(await fs.realpath(WORKSPACE), await resolveReal(skill.dir, true));
}
