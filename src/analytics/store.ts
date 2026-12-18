import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DATA_DIR } from "../user-dir.js";

export type CallRecord = {
  session: string;
  workspace: string;
  agent: string;
  model: string;
  input: number;
  output: number;
};
export type ToolRecord = { session: string; workspace: string; agent: string; tool: string; ok: boolean };

export type Range = { from?: number; to?: number }; // ms, from included and to excluded

export type Totals = { calls: number; input: number; output: number; toolCalls: number };
export type SessionStats = Totals & { session: string; firstAt: number; lastAt: number; models: string[] };
export type FolderStats = Totals & { workspace: string; lastAt: number; sessions: SessionStats[] };
export type ToolStats = { tool: string; count: number; errors: number };
export type Report = { totals: Totals; tools: ToolStats[]; folders: FolderStats[] };

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS calls (
    ts INTEGER NOT NULL, session TEXT NOT NULL, workspace TEXT NOT NULL, agent TEXT NOT NULL,
    model TEXT NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS calls_ts ON calls (ts);
  CREATE INDEX IF NOT EXISTS calls_session ON calls (workspace, session);
  CREATE TABLE IF NOT EXISTS tool_calls (
    ts INTEGER NOT NULL, session TEXT NOT NULL, workspace TEXT NOT NULL, agent TEXT NOT NULL,
    tool TEXT NOT NULL, ok INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tool_calls_ts ON tool_calls (ts);
  CREATE INDEX IF NOT EXISTS tool_calls_session ON tool_calls (workspace, session);
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;
const BUSY_TIMEOUT_MS = 3000;

export function createStore(file: string) {
  let db: DatabaseSync | undefined;

  // Opened on first use: importing the module does no I/O.
  function open(): DatabaseSync {
    if (db) return db;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const opened = new DatabaseSync(file);
    opened.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}; PRAGMA journal_mode = WAL;`);
    opened.exec(SCHEMA);
    return (db = opened);
  }

  const where = ({ from, to }: Range, column = "ts") => {
    const clauses: string[] = [];
    const params: number[] = [];
    if (from !== undefined) (clauses.push(`${column} >= ?`), params.push(from));
    if (to !== undefined) (clauses.push(`${column} < ?`), params.push(to));
    return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
  };

  const isEnabled = (): boolean => open().prepare("SELECT value FROM meta WHERE key = 'enabled'").get()?.value !== "off";

  return {
    isEnabled,

    setEnabled(on: boolean): void {
      open().prepare("INSERT INTO meta (key, value) VALUES ('enabled', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(on ? "on" : "off");
    },

    recordCall(r: CallRecord, now = Date.now()): void {
      if (!isEnabled()) return;
      open()
        .prepare("INSERT INTO calls (ts, session, workspace, agent, model, input, output) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(now, r.session, r.workspace, r.agent, r.model, r.input, r.output);
    },

    recordTool(r: ToolRecord, now = Date.now()): void {
      if (!isEnabled()) return;
      open()
        .prepare("INSERT INTO tool_calls (ts, session, workspace, agent, tool, ok) VALUES (?, ?, ?, ?, ?, ?)")
        .run(now, r.session, r.workspace, r.agent, r.tool, r.ok ? 1 : 0);
    },

    // A deleted session leaves no trace: its calls go from the totals too.
    forgetSession(workspace: string, session: string): void {
      const conn = open();
      conn.prepare("DELETE FROM calls WHERE workspace = ? AND session = ?").run(workspace, session);
      conn.prepare("DELETE FROM tool_calls WHERE workspace = ? AND session = ?").run(workspace, session);
    },

    report(range: Range = {}): Report {
      const conn = open();
      const w = where(range);

      const calls = conn
        .prepare(
          `SELECT workspace, session, COUNT(*) AS calls, SUM(input) AS input, SUM(output) AS output,
                  MIN(ts) AS firstAt, MAX(ts) AS lastAt, GROUP_CONCAT(DISTINCT model) AS models
           FROM calls ${w.sql} GROUP BY workspace, session`,
        )
        .all(...w.params) as any[];
      const tools = conn
        .prepare(`SELECT workspace, session, tool, COUNT(*) AS count, SUM(1 - ok) AS errors, MIN(ts) AS firstAt, MAX(ts) AS lastAt FROM tool_calls ${w.sql} GROUP BY workspace, session, tool`)
        .all(...w.params) as any[];

      const sessions = new Map<string, SessionStats & { workspace: string }>();
      const stat = (workspace: string, session: string, at: number) => {
        const key = `${workspace}\0${session}`;
        let s = sessions.get(key);
        if (!s) sessions.set(key, (s = { workspace, session, calls: 0, input: 0, output: 0, toolCalls: 0, firstAt: at, lastAt: at, models: [] }));
        s.firstAt = Math.min(s.firstAt, at);
        return s;
      };
      for (const c of calls) {
        const s = stat(c.workspace, c.session, c.firstAt);
        Object.assign(s, { calls: c.calls, input: c.input, output: c.output, models: String(c.models).split(",") });
        s.lastAt = Math.max(s.lastAt, c.lastAt);
      }
      const toolTotals = new Map<string, ToolStats>();
      for (const t of tools) {
        const s = stat(t.workspace, t.session, t.firstAt);
        s.toolCalls += t.count;
        s.lastAt = Math.max(s.lastAt, t.lastAt);
        const total = toolTotals.get(t.tool) ?? { tool: t.tool, count: 0, errors: 0 };
        total.count += t.count;
        total.errors += t.errors;
        toolTotals.set(t.tool, total);
      }

      const folders = new Map<string, FolderStats>();
      for (const { workspace, ...s } of sessions.values()) {
        const f = folders.get(workspace) ?? { workspace, calls: 0, input: 0, output: 0, toolCalls: 0, lastAt: 0, sessions: [] };
        folders.set(workspace, f);
        f.sessions.push(s);
        f.calls += s.calls;
        f.input += s.input;
        f.output += s.output;
        f.toolCalls += s.toolCalls;
        f.lastAt = Math.max(f.lastAt, s.lastAt);
      }
      const sorted = [...folders.values()].sort((a, b) => b.lastAt - a.lastAt);
      for (const f of sorted) f.sessions.sort((a, b) => b.lastAt - a.lastAt);

      const totals = sorted.reduce<Totals>(
        (sum, f) => ({ calls: sum.calls + f.calls, input: sum.input + f.input, output: sum.output + f.output, toolCalls: sum.toolCalls + f.toolCalls }),
        { calls: 0, input: 0, output: 0, toolCalls: 0 },
      );
      return { totals, tools: [...toolTotals.values()].sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool)), folders: sorted };
    },

    close(): void {
      db?.close();
      db = undefined;
    },
  };
}

export type AnalyticsStore = ReturnType<typeof createStore>;

let store: AnalyticsStore | undefined;

export const analytics = (): AnalyticsStore => (store ??= createStore(path.join(DATA_DIR, "analytics.db")));

// Tests replace the store so they never write the real data/ folder.
export const setAnalytics = (replacement: AnalyticsStore): void => {
  store = replacement;
};

// Metrics are a side channel: a locked or broken database must never stop a turn.
export function safely(write: (store: AnalyticsStore) => void): void {
  try {
    write(analytics());
  } catch {}
}
