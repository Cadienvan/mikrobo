import { readSession } from "#agents/sessions.js";
import { conversations } from "../conversation.js";
import { closeConversation, openConversation, resumableConfig, sessionOpenIn } from "../lifecycle.js";
import { Command } from "./models.js";

export const tabs: Command = {
  name: "tabs",
  description: "Elenca le tab (conversazioni in parallelo), aprine una nuova o chiudine una",
  usage: "/tabs [new [sessione] | close [id]]",
  details: [
    "`/tabs`: tab aperte, con sessione e titolo",
    "`/tabs new`: apre una tab con una sessione nuova; `/tabs new <sessione>` riprende una sessione in una nuova tab",
    "`/tabs close [id]`: chiude la tab indicata (o questa); l'ultima tab non si chiude",
  ],
  async run(args, { conversation }) {
    const [first, second] = args.trim().split(/\s+/);

    if (first === "new") {
      if (!second) return `Nuova tab ${openConversation().tabId}: passa a quella nella pagina.`;
      const resumed = readSession(second);
      if (typeof resumed === "string") return resumed;
      const { config, note } = await resumableConfig(resumed);
      const owner = sessionOpenIn(resumed.id);
      if (owner) return `La sessione ${resumed.id} è già aperta nella tab ${owner.tabId}.`;
      return `Nuova tab ${openConversation(resumed.id, resumed.messages, config).tabId} con la sessione ${resumed.id}.${note}`;
    }

    if (first === "close") {
      const target = second ? [...conversations.values()].find((c) => c.tabId.startsWith(second)) : conversation;
      if (!target) return `Tab non trovata: ${second}`;
      return closeConversation(target) ? `Tab ${target.tabId} chiusa.` : "Non posso chiudere l'ultima tab.";
    }

    if (first) return "Usa `/tabs`, `/tabs new [sessione]` o `/tabs close [id]`.";
    return [...conversations.values()]
      .map((c) => `- \`${c.tabId}\` · sessione \`${c.sessionId}\` · ${c.title || "(vuota)"}${c === conversation ? " (questa)" : ""}${c.busy ? " · al lavoro" : ""}`)
      .join("\n");
  },
};
