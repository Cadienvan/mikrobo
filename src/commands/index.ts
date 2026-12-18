import { Command, CommandContext } from "./models.js";
import { model, effort } from "./model.js";
import { agents } from "./agents.js";
import { auto } from "./auto.js";
import { analyticsCommand } from "./analytics.js";
import { tabs } from "./tabs.js";
import { context } from "./context.js";
import { mcpCommand } from "./mcp.js";
import { network } from "./network.js";
import { rulesCommand } from "./rules.js";
import { schedule } from "./schedule.js";
import { clear, session } from "./session.js";
import { provider, setup } from "./setup.js";
import { skills } from "./skills.js";
import { listSkills } from "../skills/skills.js";

const commands: Record<string, Command> = {};
const register = (command: Command) => {
  commands[command.name] = command;
};

register(setup);
register(provider);
register(model);
register(effort);
register(agents);
register(tabs);
register(session);
register(clear);
register(schedule);
register(context);
register(network);
register(auto);
register(skills);
register(mcpCommand);
register(rulesCommand);
register(analyticsCommand);
register({
  name: "help",
  description: "List the commands",
  async run() {
    return Object.values(commands)
      .map((c) => [`- \`${c.usage ?? "/" + c.name}\`: ${c.description}`, ...(c.details ?? []).map((d) => `  - ${d}`)].join("\n"))
      .join("\n");
  },
});

// Arguments are kept as written: the /schedule prompt can span multiple lines.
function parseInput(input: string): { head: string; args: string } {
  const [, head, args] = input.match(/^\/\s*(\S*)\s*([\s\S]*)$/)!;
  return { head, args: args.trimEnd() };
}

export async function runEphemeral(input: string, ctx: CommandContext): Promise<{ notice: string; failed: boolean } | null> {
  if (!input.startsWith("/")) return null;
  const { head, args } = parseInput(input);
  const command = commands[head];
  const ephemeral = typeof command?.ephemeral === "function" ? command.ephemeral(args) : command?.ephemeral;
  if (!command || !ephemeral) return null;
  try {
    return { notice: await command.run(args, ctx), failed: false };
  } catch (err: any) {
    return { notice: err.message, failed: true };
  }
}

// Returns null if the input is not a command.
export async function runCommand(input: string, ctx: CommandContext): Promise<string | null> {
  if (!input.startsWith("/")) return null;
  const { head, args } = parseInput(input);
  const command = commands[head];
  if (!command) return `Unknown command: /${head}. Use \`/help\`.`;
  try {
    return await command.run(args, ctx);
  } catch (err: any) {
    return `Error in /${head}: ${err.message}`;
  }
}

// A skill is invoked like a command: "/name task". It reaches the model as a request to load it, not as a command.
export function skillRequest(input: string, userRoot: string, workspace: string): string | null {
  if (!input.startsWith("/")) return null;
  const { head, args } = parseInput(input);
  if (commands[head]) return null; // a command wins over a skill with the same name
  const skill = listSkills(userRoot, workspace).skills.find((s) => s.name === head);
  if (!skill) return null;
  return `Use the skill "${skill.name}": load it with skill_load and follow it${args ? ` for this task:\n${args}` : "."}`;
}

export type Suggestion = { name: string; description: string; kind: "command" | "skill"; hint?: string };

// A command's arguments come from its usage, "/name <arguments>": written once, for /help and for the hint.
const hintOf = (c: Command): { hint?: string } => {
  const hint = c.usage?.startsWith(`/${c.name} `) ? c.usage.slice(c.name.length + 2).trim() : "";
  return hint ? { hint } : {};
};

// What the page offers when the user types "/": the commands, then the skills that no command hides.
export function suggestions(userRoot: string, workspace: string): Suggestion[] {
  const found = Object.values(commands).map((c): Suggestion => ({ name: c.name, description: c.description, kind: "command", ...hintOf(c) }));
  const extra = listSkills(userRoot, workspace)
    .skills.filter((s) => !commands[s.name])
    .map((s): Suggestion => ({ name: s.name, description: s.description.replace(/\s+/g, " "), kind: "skill", ...(s.argumentHint ? { hint: s.argumentHint } : {}) }));
  return [...found, ...extra];
}
