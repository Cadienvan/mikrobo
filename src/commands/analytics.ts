import { toRange } from "../analytics/range.js";
import { FolderStats, Report, SessionStats, analytics } from "../analytics/store.js";
import { Command } from "./models.js";

const USAGE = "/analytics [on|off] [--from YYYY-MM-DD] [--to YYYY-MM-DD]";
const SESSIONS_PER_FOLDER = 10;
const TOP_TOOLS = 10;

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const date = (at: number) => new Date(at).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" });
const usage = (t: { calls: number; input: number; output: number; toolCalls: number }) =>
  `${t.calls} calls · in ${compact.format(t.input)} · out ${compact.format(t.output)} · ${t.toolCalls} tool calls`;

const describeSession = (s: SessionStats) => `  - \`${s.session}\` · ${date(s.lastAt)} · ${usage(s)}${s.models.length ? ` · ${s.models.join(", ")}` : ""}`;

function describeFolder(f: FolderStats): string {
  const shown = f.sessions.slice(0, SESSIONS_PER_FOLDER).map(describeSession);
  const more = f.sessions.length - shown.length;
  return [`- \`${f.workspace}\` · ${f.sessions.length} sessions · ${usage(f)}`, ...shown, ...(more > 0 ? [`  - … and ${more} more (all in the page)`] : [])].join("\n");
}

function describeReport(report: Report, from?: string, to?: string): string {
  const period = from || to ? ` (${from ?? "start"} → ${to ?? "today"})` : "";
  if (!report.folders.length) return `No data${period}.`;
  const tools = report.tools.slice(0, TOP_TOOLS).map((t) => `${t.tool} ${t.count}${t.errors ? ` (${t.errors} failed)` : ""}`);
  return [
    `Analytics${period}: ${usage(report.totals)}`,
    ...(tools.length ? [`Top tools: ${tools.join(" · ")}`] : []),
    "",
    ...report.folders.map(describeFolder),
    "",
    "Input is summed over calls: every call resends the history.",
  ].join("\n");
}

function parse(args: string): { toggle?: "on" | "off"; from?: string; to?: string } {
  const tokens = args.trim().split(/\s+/).filter(Boolean);
  const result: { toggle?: "on" | "off"; from?: string; to?: string } = {};
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "on" || t === "off") result.toggle = t;
    else if (t === "--from" || t === "--to") {
      const value = tokens[++i];
      if (!value) throw new Error(`Missing value for ${t}. Use \`${USAGE}\`.`);
      result[t === "--from" ? "from" : "to"] = value;
    } else throw new Error(`Unknown argument: ${t}. Use \`${USAGE}\`.`);
  }
  return result;
}

export const analyticsCommand: Command = {
  name: "analytics",
  description: "Show token and tool usage per folder and session, or turn collection on or off",
  usage: USAGE,
  details: [
    "`/analytics`: totals, top tools, and every folder with the impact of its sessions",
    "`--from` / `--to`: local days, both included",
    "`/analytics on|off`: collection is on by default; turning it off keeps what was already collected",
    "tokens come from Ollama's counters (input, output); cached tokens are not reported by Ollama",
    "only names and counts are stored, never prompts, arguments or results",
  ],
  ephemeral: true,
  async run(args) {
    const { toggle, from, to } = parse(args);
    const range = toRange(from, to);
    const store = analytics();
    if (toggle) {
      if (from || to) throw new Error(`Use \`/analytics ${toggle}\` without dates.`);
      store.setEnabled(toggle === "on");
      return `Analytics collection is ${toggle}.`;
    }
    return `${store.isEnabled() ? "" : "Collection is off (use `/analytics on`).\n"}${describeReport(store.report(range), from, to)}`;
  },
};
