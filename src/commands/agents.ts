import { getSubAgent, isActive, killSubAgent, listSubAgents } from "#agents/registry.js";
import { Command } from "./models.js";

export const agents: Command = {
  name: "agents",
  description: "Elenca i sub-agent, mostra un dettaglio o ferma un agente attivo",
  usage: "/agents [id | kill <id>]",
  details: [
    "`/agents`: tutti gli agenti, attivi prima dei completati",
    "`/agents <id>`: dettaglio di un agente (basta un prefisso dell'id)",
    "`/agents kill <id>`: ferma un agente attivo",
  ],
  async run(args) {
    const [first, second] = args.trim().split(/\s+/);
    const all = listSubAgents();

    const find = (prefix: string) => {
      const matches = all.filter((a) => a.id.startsWith(prefix) || a.id === `agent-${prefix}`);
      return matches.length === 1 ? matches[0] : undefined;
    };

    if (first === "kill") {
      const target = second ? find(second) : undefined;
      if (!target) return `Agente non trovato o ambiguo: ${second ?? "(mancante)"}`;
      return killSubAgent(target.id) ? `Agente ${target.id} fermato` : `L'agente ${target.id} era già terminato (${target.status})`;
    }

    if (first) {
      const target = find(first);
      if (!target) return `Agente non trovato o ambiguo: ${first}`;
      return [
        `**${target.id}** · ${target.status}`,
        `- modello: ${target.model}${target.effort ? ` · effort ${target.effort}` : ""}${target.tier ? ` · tier ${target.tier}` : ""}`,
        ...(target.error ? [`- errore: ${target.error}`] : []),
        `- avviato: ${new Date(target.startedAt).toLocaleString("it-IT")}`,
        `- compito: ${target.prompt.length > 300 ? `${target.prompt.slice(0, 300)}…` : target.prompt}`,
      ].join("\n");
    }

    if (!all.length) return "Nessun agente in questa sessione.";
    const sorted = [...all].sort((a, b) => Number(isActive(b)) - Number(isActive(a)));
    return sorted.map((a) => `- \`${a.id}\` · ${a.status} · ${a.model} · ${a.prompt.replace(/\s+/g, " ").slice(0, 60)}`).join("\n");
  },
};

