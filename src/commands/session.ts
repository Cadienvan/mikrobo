import { listSessions, readSession } from "#agents/sessions.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { resetSession, resumableConfig, sessionOpenIn, startNewSession } from "../lifecycle.js";
import { Command } from "./models.js";

const formatDate = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" });

export const session: Command = {
  name: "session",
  description: "List the last 30 sessions of this folder, resume one in this tab or start a new one",
  usage: "/session [id|new]",
  details: [
    "`/session`: last 30 sessions opened in this folder, with hash, date and preview",
    "`/session <id>`: resumes the session in this tab (a prefix of the hash is enough), with the model and effort of its last turn; running agents are stopped",
    "`/session new`: clears the conversation and opens a new session",
  ],
  async run(args, { conversation }) {
    const arg = args.trim();

    if (arg === "new") return `New session: ${startNewSession(conversation)}`;

    if (arg) {
      const resumed = readSession(arg, WORKSPACE);
      if (typeof resumed === "string") return resumed;
      const { config, note } = await resumableConfig(resumed);
      const owner = sessionOpenIn(resumed.id);
      if (owner && owner !== conversation) return `Session ${resumed.id} is already open in tab ${owner.tabId}.`;
      resetSession(conversation, resumed.id, resumed.messages, config);
      return `Session resumed: ${resumed.id} (${resumed.messages.length} messages)${note}`;
    }

    const sessions = listSessions(WORKSPACE);
    if (!sessions.length) return "No previous sessions.";
    const rows = sessions.map((s) => {
      const open = sessionOpenIn(s.id);
      const mark = open ? ` (tab ${open.tabId}${open === conversation ? ", this one" : ""})` : "";
      return `- \`${s.id}\` · ${formatDate(s.startedAt)} · ${s.turns} turns · ${s.preview}${mark}`;
    });
    return `Recent sessions:\n${rows.join("\n")}\n\nUse \`/session <id>\` to resume one.`;
  },
};

// The old session leaves the tab: the sidebar then lists it under "Previous", from where it can be reopened.
export const clear: Command = {
  name: "clear",
  description: "Close this session and open a new one in this tab: the old one moves to Previous",
  async run(_args, { conversation }) {
    const previous = conversation.sessionId;
    return `New session: ${startNewSession(conversation)}. The previous one, ${previous}, is under Previous.`;
  },
};
