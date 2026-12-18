import { readSession } from "#agents/sessions.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { conversations } from "../conversation.js";
import { closeConversation, openConversation, resumableConfig, sessionOpenIn } from "../lifecycle.js";
import { Command } from "./models.js";

export const tabs: Command = {
  name: "tabs",
  description: "List the tabs (parallel conversations), open a new one or close one",
  usage: "/tabs [new [session] | close [id]]",
  details: [
    "`/tabs`: open tabs, with session and title",
    "`/tabs new`: opens a tab with a new session; `/tabs new <session>` resumes a session in a new tab",
    "`/tabs close [id]`: closes the given tab (or this one); the last tab cannot be closed",
  ],
  async run(args, { conversation }) {
    const [first, second] = args.trim().split(/\s+/);

    if (first === "new") {
      if (!second) return `New tab ${openConversation().tabId}: switch to it in the page.`;
      const resumed = readSession(second, WORKSPACE);
      if (typeof resumed === "string") return resumed;
      const { config, note } = await resumableConfig(resumed);
      const owner = sessionOpenIn(resumed.id);
      if (owner) return `Session ${resumed.id} is already open in tab ${owner.tabId}.`;
      return `New tab ${openConversation(resumed.id, resumed.messages, config).tabId} with session ${resumed.id}.${note}`;
    }

    if (first === "close") {
      const target = second ? [...conversations.values()].find((c) => c.tabId.startsWith(second)) : conversation;
      if (!target) return `Tab not found: ${second}`;
      return closeConversation(target) ? `Tab ${target.tabId} closed.` : "Cannot close the last tab.";
    }

    if (first) return "Use `/tabs`, `/tabs new [session]` or `/tabs close [id]`.";
    return [...conversations.values()]
      .map((c) => `- \`${c.tabId}\` · session \`${c.sessionId}\` · ${c.title || "(empty)"}${c === conversation ? " (this one)" : ""}${c.busy ? " · working" : ""}`)
      .join("\n");
  },
};
