import type { AutoMode } from "../conversation.js";
import { stateChanged } from "../hub.js";
import { Command } from "./models.js";

const DESCRIBE: Record<AutoMode, string> = {
  off: "Auto mode off: every action that needs approval asks.",
  read: "Auto mode on for this session: reads (files outside the workspace, web pages) are approved without asking.",
  yolo:
    "Auto mode YOLO for this session: reads, writes, shell commands, code, skills and MCP tools are approved without asking. " +
    "Running a command outside the sandbox still asks, and deletions outside the workspace stay denied.",
};

export function setAutoMode(conversation: { autoMode: AutoMode }, mode: AutoMode): string {
  conversation.autoMode = mode;
  stateChanged();
  return DESCRIBE[mode];
}

export const auto: Command = {
  name: "auto",
  description: "Approve actions without asking, in this session: reads only, or everything with yolo",
  usage: "/auto [yolo|off]",
  details: [
    "`/auto`: reads outside the workspace and web pages are approved without asking",
    "`/auto yolo`: writes, shell commands, code, skills and MCP tools too (commands outside the sandbox still ask)",
    "`/auto off`: back to asking every time",
  ],
  ephemeral: true,
  async run(args, { conversation }) {
    const arg = args.trim();
    if (!arg || arg === "on") return setAutoMode(conversation, "read");
    if (arg === "yolo" || arg === "off") return setAutoMode(conversation, arg);
    if (arg === "status") return DESCRIBE[conversation.autoMode];
    return "Use `/auto`, `/auto yolo` or `/auto off`.";
  },
};
