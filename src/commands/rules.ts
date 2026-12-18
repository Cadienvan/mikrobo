import * as fs from "node:fs";
import * as path from "node:path";
import { USER_DIR } from "../user-dir.js";
import { WORKSPACE } from "#tools/files/paths.js";
import { baseRules } from "../rules/rules.js";
import { Command } from "./models.js";

const realOrSelf = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
};

export const rulesCommand: Command = {
  name: "rules",
  description: "Show which rule files are in use (not their content)",
  usage: "/rules",
  details: [
    "user and project rules (the user ones are in ~/.mikrobo, or MIKROBO_HOME) are in every agent's prompt; subfolder ones are loaded the first time a tool touches that folder",
    "in each folder the first of `MIKROBO.md`, `AGENTS.md` and `CLAUDE.md` applies; the most specific wins on conflict",
  ],
  async run(_args, { conversation }) {
    const files = baseRules(USER_DIR, WORKSPACE);
    const workspace = realOrSelf(WORKSPACE);
    const loaded = [...conversation.rulesSeen].sort().map((p) => path.relative(workspace, p).split(path.sep).join("/"));
    if (!files.length && !loaded.length) {
      return "No rule files (`MIKROBO.md`, `AGENTS.md` or `CLAUDE.md`) in the user folder, the project or the subfolders touched so far.";
    }
    return [
      ...(files.length
        ? [
            "Rules in the prompt (user first, then project):",
            ...files.map((f) => `- ${f.label} · ${f.label === "user" ? f.path : path.basename(f.path)} · ${f.text.length} characters${f.truncated ? " (truncated)" : ""}`),
          ]
        : ["No user or project rule files."]),
      ...(loaded.length ? ["", "Subfolder rules already loaded in this conversation:", ...loaded.map((p) => `- ${p}`)] : []),
    ].join("\n");
  },
};
