import { listSessions, getSessionId, newSession, resumeSession } from "#agents/sessions.js";
import { Command } from "./models.js";

const formatDate = (iso: string) => new Date(iso).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" });

export const session: Command = {
  name: "session",
  description: "Elenca le ultime 30 sessioni, riprendine una o inizia una nuova",
  usage: "/session [id|new]",
  details: [
    "`/session`: ultime 30 sessioni, con hash, data e anteprima",
    "`/session <id>`: riprende la sessione (basta un prefisso dell'hash)",
    "`/session new`: svuota la conversazione e apre una nuova sessione",
  ],
  async run(args, ctx) {
    const arg = args.trim();

    if (arg === "new") {
      ctx.resetMessages([]);
      return `Nuova sessione: ${newSession()}`;
    }

    if (arg) {
      const resumed = resumeSession(arg);
      if (typeof resumed === "string") return resumed;
      ctx.resetMessages(resumed.messages);
      return `Sessione ripresa: ${resumed.id} (${resumed.messages.length} messaggi)`;
    }

    const sessions = listSessions();
    if (!sessions.length) return "Nessuna sessione precedente.";
    const rows = sessions.map(
      (s) =>
        `- \`${s.id}\` · ${formatDate(s.startedAt)} · ${s.turns} turni · ${s.preview}${s.id === getSessionId() ? " (corrente)" : ""}`
    );
    return `Ultime sessioni:\n${rows.join("\n")}\n\nUsa \`/session <id>\` per riprenderne una.`;
  },
};
