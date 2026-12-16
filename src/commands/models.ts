import { Message } from "ollama";

// Sostituisce la cronologia della conversazione (il messaggio di sistema resta).
export type CommandContext = { messages: Message[]; resetMessages(history: Message[]): void };

export type Command = {
  name: string;
  description: string;
  usage?: string;
  details?: string[];
  run(args: string, ctx: CommandContext): Promise<string>;
};
