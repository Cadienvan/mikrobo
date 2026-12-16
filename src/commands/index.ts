import { Command, CommandContext } from "./models.js";
import { model, effort } from "./model.js";
import { agents } from "./agents.js";
import { tabs } from "./tabs.js";
import { context } from "./context.js";
import { mcpCommand } from "./mcp.js";
import { network } from "./network.js";
import { rulesCommand } from "./rules.js";
import { schedule } from "./schedule.js";
import { session } from "./session.js";
import { skills } from "./skills.js";

const commands: Record<string, Command> = {};
const register = (command: Command) => {
  commands[command.name] = command;
};

register(model);
register(effort);
register(agents);
register(tabs);
register(session);
register(schedule);
register(context);
register(network);
register(skills);
register(mcpCommand);
register(rulesCommand);
register({
  name: "help",
  description: "Elenca i comandi",
  async run() {
    return Object.values(commands)
      .map((c) => [`- \`${c.usage ?? "/" + c.name}\`: ${c.description}`, ...(c.details ?? []).map((d) => `  - ${d}`)].join("\n"))
      .join("\n");
  },
});

// Gli argomenti restano come scritti: il prompt di /schedule può avere più righe.
function parseInput(input: string): { head: string; args: string } {
  const [, head, args] = input.match(/^\/\s*(\S*)\s*([\s\S]*)$/)!;
  return { head, args: args.trimEnd() };
}

export async function runEphemeral(input: string, ctx: CommandContext): Promise<{ notice: string; failed: boolean } | null> {
  if (!input.startsWith("/")) return null;
  const { head, args } = parseInput(input);
  const command = commands[head];
  if (!command?.ephemeral) return null;
  try {
    return { notice: await command.run(args, ctx), failed: false };
  } catch (err: any) {
    return { notice: err.message, failed: true };
  }
}

// Restituisce null se l'input non è un comando.
export async function runCommand(input: string, ctx: CommandContext): Promise<string | null> {
  if (!input.startsWith("/")) return null;
  const { head, args } = parseInput(input);
  const command = commands[head];
  if (!command) return `Comando sconosciuto: /${head}. Usa \`/help\`.`;
  try {
    return await command.run(args, ctx);
  } catch (err: any) {
    return `Errore in /${head}: ${err.message}`;
  }
}
