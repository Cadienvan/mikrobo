import { MAIN_AGENT_ID, ROOT_DIR } from "../agents/constants.js";
import { currentIfAny } from "../conversation.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { listSkills, skillsPromptSection } from "../skills/skills.js";
import { applyRules, baseRules, composeSystemPrompt } from "./rules.js";

// Prompt di sistema di un agente: quello di base più le regole di installazione e progetto e l'elenco delle skill, riletti a ogni chiamata.
export const systemPromptFor = (base: string): string =>
  composeSystemPrompt(base, baseRules(ROOT_DIR, WORKSPACE), skillsPromptSection(listSkills(ROOT_DIR, WORKSPACE).skills));

// Regole delle sottocartelle per il file che un tool sta toccando, una volta sola per agente.
export function withRules(agentId: string, target: string, text: string): string {
  const conversation = currentIfAny(); // fuori da una conversazione (es. in un test) le regole non servono: il tool non deve fallire
  if (!conversation) return text;
  const seen = agentId === MAIN_AGENT_ID ? conversation.rulesSeen : conversation.agents.get(agentId)?.rulesSeen;
  return seen ? applyRules({ workspace: WORKSPACE, installRoot: ROOT_DIR, seen, target, text }) : text;
}
