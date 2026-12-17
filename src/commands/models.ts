import { Conversation } from "../conversation.js";

export type CommandContext = { conversation: Conversation };

export type Command = {
  name: string;
  description: string;
  usage?: string;
  details?: string[];
  ephemeral?: boolean; // runs outside the conversation: neither the command nor its reply ends up in the session
  run(args: string, ctx: CommandContext): Promise<string>;
};
