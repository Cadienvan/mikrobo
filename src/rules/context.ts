import { MAIN_AGENT_ID, ROOT_DIR } from "../agents/constants.js";
import { currentIfAny } from "../conversation.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { listSkills, skillsPromptSection } from "../skills/skills.js";
import { applyRules, baseRules, composeSystemPrompt } from "./rules.js";

// An agent's system prompt: the base one plus installation and project rules and the skill list, reread on every call.
export const systemPromptFor = (base: string): string =>
  composeSystemPrompt(base, baseRules(ROOT_DIR, WORKSPACE), skillsPromptSection(listSkills(ROOT_DIR, WORKSPACE).skills));

// Subfolder rules for the file a tool is touching, only once per agent.
export function withRules(agentId: string, target: string, text: string): string {
  const conversation = currentIfAny(); // outside a conversation (e.g. in a test) rules are not needed: the tool must not fail
  if (!conversation) return text;
  const seen = agentId === MAIN_AGENT_ID ? conversation.rulesSeen : conversation.agents.get(agentId)?.rulesSeen;
  return seen ? applyRules({ workspace: WORKSPACE, installRoot: ROOT_DIR, seen, target, text }) : text;
}
