import * as fs from "node:fs";
import * as path from "node:path";
import { ROOT_DIR } from "#agents/constants.js";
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
  description: "Mostra quali file di regole sono in uso (non il loro contenuto)",
  usage: "/rules",
  details: [
    "installazione e progetto stanno nel prompt di ogni agente; quelli delle sottocartelle si caricano la prima volta che un tool tocca quella cartella",
    "in ogni cartella vale il primo tra `MIKROBO.md`, `AGENTS.md` e `CLAUDE.md`; il più specifico vince in caso di conflitto",
  ],
  async run(_args, { conversation }) {
    const files = baseRules(ROOT_DIR, WORKSPACE);
    const workspace = realOrSelf(WORKSPACE);
    const loaded = [...conversation.rulesSeen].sort().map((p) => path.relative(workspace, p).split(path.sep).join("/"));
    if (!files.length && !loaded.length) {
      return "Nessun file di regole (`MIKROBO.md`, `AGENTS.md` o `CLAUDE.md`) in installazione, progetto o nelle sottocartelle già toccate.";
    }
    return [
      ...(files.length
        ? [
            "Regole nel prompt (prima installazione, poi progetto):",
            ...files.map((f) => `- ${f.label} · ${f.label === "installazione" ? f.path : path.basename(f.path)} · ${f.text.length} caratteri${f.truncated ? " (troncato)" : ""}`),
          ]
        : ["Nessun file di regole di installazione o progetto."]),
      ...(loaded.length ? ["", "Regole di sottocartella già caricate in questa conversazione:", ...loaded.map((p) => `- ${p}`)] : []),
    ].join("\n");
  },
};
