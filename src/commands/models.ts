import { Conversation } from "../conversation.js";

export type CommandContext = { conversation: Conversation };

export type Command = {
  name: string;
  description: string;
  usage?: string;
  details?: string[];
  // Runs outside the conversation: neither the command nor its reply ends up in the session.
  // A function decides from the arguments (only /mcp add, which may carry secrets, is ephemeral).
  ephemeral?: boolean | ((args: string) => boolean);
  run(args: string, ctx: CommandContext): Promise<string>;
};
