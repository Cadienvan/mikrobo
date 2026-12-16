import { Conversation } from "../conversation.js";

export type CommandContext = { conversation: Conversation };

export type Command = {
  name: string;
  description: string;
  usage?: string;
  details?: string[];
  ephemeral?: boolean; // eseguito fuori dalla conversazione: né comando né risposta finiscono nella sessione
  run(args: string, ctx: CommandContext): Promise<string>;
};
