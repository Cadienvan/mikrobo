import { bashExit } from "./tools.js";
import type { TimelineItem } from "./session-state.js";

type ToolItem = Extract<TimelineItem, { kind: "tool" }>;

// Several tool calls in a row, with the reasoning between them, shown as one line that opens into the detail.
export type Chain = { kind: "chain"; id: number; items: TimelineItem[]; tools: ToolItem[]; ms: number; running: boolean; failed: boolean };
export type Row = TimelineItem | Chain;

export function toolFailed(item: ToolItem): boolean {
  const exit = item.name === "bash" || item.name === "run_code" ? bashExit(item.result?.text) : null;
  return Boolean(item.result?.error) || (exit !== null && !exit.ok);
}

function chainOf(items: TimelineItem[]): Chain {
  const tools = items.filter((i): i is ToolItem => i.kind === "tool");
  // What the user waited: each call, and each stretch of reasoning, as the detail shows them.
  const ms = items.reduce((sum, i) => sum + (i.kind === "tool" ? (i.ms ?? 0) : i.kind === "reasoning" ? (i.seconds ?? 0) * 1000 : 0), 0);
  return { kind: "chain", id: items[0].id, items, tools, ms, running: tools.some((t) => !t.result), failed: tools.some(toolFailed) };
}

// A stretch of tool calls and reasoning: kept as one block whether or not it is a chain yet, so it stays in place when it becomes one.
export type Run = { kind: "run"; id: number; items: TimelineItem[]; chain: Chain | null };

export function groupRuns(items: TimelineItem[]): (TimelineItem | Run)[] {
  const rows: (TimelineItem | Run)[] = [];
  let run: TimelineItem[] = [];
  const flush = () => {
    if (run.length) rows.push({ kind: "run", id: run[0].id, items: run, chain: run.filter((i) => i.kind === "tool").length >= 2 ? chainOf(run) : null });
    run = [];
  };
  for (const item of items) {
    if (item.kind === "tool" || item.kind === "reasoning") run.push(item);
    else {
      flush();
      rows.push(item);
    }
  }
  flush();
  return rows;
}

export function groupChains(items: TimelineItem[]): Row[] {
  return groupRuns(items).flatMap((row): Row[] => (row.kind !== "run" ? [row] : row.chain ? [row.chain] : row.items));
}

export function formatDuration(ms: number): string {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
