import { mcp } from "../mcp/default.js";
import { disableServer, enableServer, refreshEnabled } from "../mcp/tools.js";
import { Command } from "./models.js";

const USAGE = "Usa `/mcp`, `/mcp enable <server>`, `/mcp disable <server>`, `/mcp tools <server>` oppure `/mcp reload`.";

// Come per gli schedule: il nome esatto, o un prefisso che ne indichi uno solo.
function findServer(prefix: string): string {
  const names = mcp.scan().servers.map((s) => s.name);
  if (names.includes(prefix)) return prefix;
  const matches = names.filter((n) => n.startsWith(prefix));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error(`Nome ambiguo: ${prefix} (${matches.join(", ")})`);
  throw new Error(`Server MCP non configurato: ${prefix}`);
}

const oneLine = (text: string, max = 100): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

export const mcpCommand: Command = {
  name: "mcp",
  description: "Gestisce i server MCP: elenco, attivazione per questa tab, ricarica della configurazione",
  usage: "/mcp [enable|disable|tools|reload]",
  details: [
    "`/mcp`: server configurati con origine, stato e se sono attivi in questa tab",
    "`/mcp enable <server>`: avvia il server e porta i suoi tool nella tab; ogni chiamata chiede la tua approvazione (con \"sempre\" per tool, fino a fine sessione)",
    "`/mcp disable <server>`: toglie i suoi tool da questa tab; il processo resta per le altre tab",
    "`/mcp tools <server>`: elenca i tool del server, anche senza attivarlo (lo avvia)",
    "`/mcp reload`: rilegge la configurazione, chiude i server cambiati o rimossi e aggiorna i tool di quelli attivi",
    "i server si definiscono in `mcpServers` di mikrobo.config.json e in `.mikrobo/mcp.json` (il progetto vince per nome); un server parte solo con `enable` o `tools`",
  ],
  async run(args, { conversation }) {
    const [action, target, ...extra] = args.trim().split(/\s+/).filter(Boolean);

    if (!action) {
      const { servers, problems } = mcp.scan();
      if (!servers.length && !problems.length) {
        return "Nessun server MCP configurato. Aggiungi `mcpServers` a mikrobo.config.json oppure crea `.mikrobo/mcp.json`.";
      }
      const rows = servers.map((s) => {
        const info = mcp.info(s.name);
        const active = conversation.mcpEnabled.has(s.name) ? `attivo (${conversation.mcpEnabled.get(s.name)!.length} tool)` : "non attivo";
        const state = info.status === "error" ? `errore: ${info.error}` : info.status;
        return `- \`${s.name}\` · ${s.source} · ${state} · ${active}`;
      });
      return [
        ...(rows.length ? ["Server MCP (lo stato è del processo, condiviso tra le tab; \"attivo\" vale per questa tab):", ...rows] : []),
        ...(problems.length ? [...(rows.length ? [""] : []), "Problemi:", ...problems.map((p) => `- ${p}`)] : []),
      ].join("\n");
    }

    if (action === "reload") {
      if (target) return USAGE;
      await mcp.reload();
      const report = await refreshEnabled(conversation, mcp);
      const { problems } = mcp.scan();
      return ["Configurazione MCP riletta.", ...report.map((r) => `- ${r}`), ...problems.map((p) => `- Problema: ${p}`)].join("\n");
    }

    if ((action === "enable" || action === "disable" || action === "tools") && target && !extra.length) {
      const name = findServer(target);
      if (action === "enable") {
        const count = await enableServer(conversation, mcp, name);
        return `Server \`${name}\` attivato in questa tab: ${count} tool. Ogni chiamata chiede la tua approvazione.`;
      }
      if (action === "disable") {
        return disableServer(conversation, name) ? `Server \`${name}\` disattivato in questa tab.` : `Il server \`${name}\` non era attivo in questa tab.`;
      }
      const tools = await mcp.tools(name);
      const active = conversation.mcpEnabled.has(name) ? "" : `\n\nNon è attivo in questa tab: \`/mcp enable ${name}\` per usarli.`;
      return tools.length
        ? `Tool di \`${name}\`:\n${tools.map((t) => `- \`${t.name}\`${t.description ? ` — ${oneLine(t.description)}` : ""}`).join("\n")}${active}`
        : `Il server \`${name}\` non espone tool.${active}`;
    }

    return USAGE;
  },
};
