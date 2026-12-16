import { listSessions, readSession } from "#agents/sessions.js";
import { resetSession, resumableConfig, sessionOpenIn, startNewSession } from "../lifecycle.js";
import { Command } from "./models.js";

const formatDate = (iso: string) => new Date(iso).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" });

export const session: Command = {
  name: "session",
  description: "Elenca le ultime 30 sessioni, riprendine una in questa tab o inizia una nuova",
  usage: "/session [id|new]",
  details: [
    "`/session`: ultime 30 sessioni, con hash, data e anteprima",
    "`/session <id>`: riprende la sessione in questa tab (basta un prefisso dell'hash); con il modello e l'effort del suo ultimo turno; gli agenti in corso vengono fermati",
    "`/session new`: svuota la conversazione e apre una nuova sessione",
  ],
  async run(args, { conversation }) {
    const arg = args.trim();

    if (arg === "new") return `Nuova sessione: ${startNewSession(conversation)}`;

    if (arg) {
      const resumed = readSession(arg);
      if (typeof resumed === "string") return resumed;
      const { config, note } = await resumableConfig(resumed);
      const owner = sessionOpenIn(resumed.id);
      if (owner && owner !== conversation) return `La sessione ${resumed.id} è già aperta nella tab ${owner.tabId}.`;
      resetSession(conversation, resumed.id, resumed.messages, config);
      return `Sessione ripresa: ${resumed.id} (${resumed.messages.length} messaggi)${note}`;
    }

    const sessions = listSessions();
    if (!sessions.length) return "Nessuna sessione precedente.";
    const rows = sessions.map((s) => {
      const open = sessionOpenIn(s.id);
      const mark = open ? ` (tab ${open.tabId}${open === conversation ? ", questa" : ""})` : "";
      return `- \`${s.id}\` · ${formatDate(s.startedAt)} · ${s.turns} turni · ${s.preview}${mark}`;
    });
    return `Ultime sessioni:\n${rows.join("\n")}\n\nUsa \`/session <id>\` per riprenderne una.`;
  },
};
