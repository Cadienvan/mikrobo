import { Command, CommandContext } from "./models.js";
import { model } from "./model.js";
import { context } from "./context.js";
import { network } from "./network.js";
import { session } from "./session.js";

const commands: Record<string, Command> = {};
const register = (command: Command) => {
  commands[command.name] = command;
};

register(model);
register(session);
register(context);
register(network);
register({
  name: "help",
  description: "Elenca i comandi",
  async run() {
    return Object.values(commands)
      .map((c) => [`- \`${c.usage ?? "/" + c.name}\`: ${c.description}`, ...(c.details ?? []).map((d) => `  - ${d}`)].join("\n"))
      .join("\n");
  },
});

// Restituisce null se l'input non è un comando.
export async function runCommand(input: string, ctx: CommandContext): Promise<string | null> {
  if (!input.startsWith("/")) return null;
  const [head, ...rest] = input.slice(1).trim().split(/\s+/);
  const command = commands[head];
  if (!command) return `Comando sconosciuto: /${head}. Usa \`/help\`.`;
  try {
    return await command.run(rest.join(" "), ctx);
  } catch (err: any) {
    return `Errore in /${head}: ${err.message}`;
  }
}
