import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { DATA_DIR } from "../agents/constants.js";
import type { Effort, Tier } from "../config.js";
import { nextRun, parseCadence } from "./cadence.js";

export type Outcome = "ok" | "error" | "stopped" | "limit";

type CurrentRun = { n: number; pid: number; startedAt: number; session?: string };

export type RunRecord = { n: number; startedAt: number; endedAt?: number; outcome: Outcome | "running"; session?: string; text: string };

type SavedRun = RunRecord & { outcome: Outcome };

export type Schedule = {
  id: string;
  prompt: string;
  cadence: string;
  status: "active" | "paused" | "done";
  autoDestroy: boolean;
  reuseTab: boolean;
  workspace: string;
  model: string;
  effort?: Effort;
  tier?: Tier;
  anchorAt: number;
  nextRunAt: number | null;
  runs: number;
  run?: CurrentRun;
  lastRun?: { n: number; at: number; outcome: Outcome };
};

export type ScheduleView = Schedule & { running: boolean };
export type NewSchedule = Pick<Schedule, "prompt" | "cadence" | "autoDestroy" | "reuseTab" | "workspace" | "model" | "effort" | "tier">;

export const MAX_RUNS = 100;
const LATE_MS = 60_000;
const TAB_HOLD_MS = 10_000;
const LOCK_WAIT_MS = 2000;
const LOCK_RETRY_MS = 20;
const LOCK_STALE_MS = 10_000;

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    return err.code === "EPERM";
  }
}

// A saved date may already be past: here it only needs recognising, not validating.
const isOneShot = (cadence: string): boolean => /^\d{4}-\d{2}-\d{2} /.test(cadence);

export type ScheduleStore = ReturnType<typeof createStore>;

// Several MIKROBO instances can share the folder: every change rereads the file under lock.
export function createStore(dir: string) {
  const file = path.join(dir, "schedules.json");
  const lockFile = path.join(dir, "schedules.lock");
  const runsFile = (id: string) => path.join(dir, "schedule-runs", `${id}.jsonl`);
  const ownRuns = new Set<string>();
  const tabFile = (id: string) => path.join(dir, "schedule-runs", `${id}.tab`);
  const runKey = (id: string, n: number) => `${id}:${n}`;

  const isRunning = ({ id, run }: Schedule): boolean =>
    run !== undefined && (run.pid === process.pid ? ownRuns.has(runKey(id, run.n)) : processAlive(run.pid));

  // The file's freshness counts too: after a reboot the same pid may belong to another program.
  function isTabHeldElsewhere({ id }: Schedule): boolean {
    const age = Date.now() - (fs.statSync(tabFile(id), { throwIfNoEntry: false })?.mtimeMs ?? 0);
    if (age > TAB_HOLD_MS) return false;
    const pid = Number(fs.readFileSync(tabFile(id), "utf-8"));
    return pid > 0 && pid !== process.pid && processAlive(pid);
  }

  function read(): Schedule[] {
    let text: string;
    try {
      text = fs.readFileSync(file, "utf-8");
    } catch (err: any) {
      if (err.code === "ENOENT") return [];
      throw err;
    }
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
    throw new Error(`The schedules file is unreadable, fix or move it: ${file}`);
  }

  function replaceFile(target: string, content: string): void {
    const temp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(temp, content);
    fs.renameSync(temp, target);
  }

  async function lock(): Promise<() => void> {
    fs.mkdirSync(dir, { recursive: true });
    const owner = randomBytes(8).toString("hex");
    const deadline = Date.now() + LOCK_WAIT_MS;
    for (;;) {
      try {
        fs.writeFileSync(lockFile, owner, { flag: "wx" });
        return () => {
          if (fs.existsSync(lockFile) && fs.readFileSync(lockFile, "utf-8") === owner) fs.rmSync(lockFile);
        };
      } catch (err: any) {
        if (err.code !== "EEXIST") throw err;
      }
      const age = Date.now() - (fs.statSync(lockFile, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
      if (age > LOCK_STALE_MS) {
        fs.rmSync(lockFile, { force: true });
        continue;
      }
      if (Date.now() > deadline) throw new Error("The schedules file is locked by another instance: try again.");
      await sleep(LOCK_RETRY_MS);
    }
  }

  // `change` is synchronous: the lock lasts only for one read and one write.
  async function mutate<T>(change: (schedules: Schedule[]) => T): Promise<T> {
    const release = await lock();
    try {
      const schedules = read();
      const result = change(schedules);
      replaceFile(file, JSON.stringify(schedules, null, 2) + "\n");
      return result;
    } finally {
      release();
    }
  }

  function find(schedules: Schedule[], prefix: string): Schedule {
    const matches = prefix ? schedules.filter((s) => s.id.startsWith(prefix)) : [];
    if (!matches.length) throw new Error(`Schedule not found: ${prefix || "(missing id)"}`);
    if (matches.length > 1) throw new Error(`Ambiguous ID: ${prefix}`);
    return matches[0];
  }

  function readRuns(id: string): SavedRun[] {
    if (!fs.existsSync(runsFile(id))) return [];
    return fs
      .readFileSync(runsFile(id), "utf-8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  function recordRun(schedule: Schedule, record: SavedRun): void {
    fs.mkdirSync(path.dirname(runsFile(schedule.id)), { recursive: true });
    const kept = [...readRuns(schedule.id).filter((r) => r.n !== record.n), record].slice(-MAX_RUNS);
    replaceFile(runsFile(schedule.id), kept.map((r) => JSON.stringify(r) + "\n").join(""));
    schedule.lastRun = { n: record.n, at: record.startedAt, outcome: record.outcome };
    delete schedule.run;
  }

  // MIKROBO may have exited mid-run, or after saving the result but before updating the schedule.
  const interruptedRun = (id: string, { n, startedAt, session }: CurrentRun): SavedRun =>
    readRuns(id).find((r) => r.n === n) ?? { n, startedAt, session, outcome: "stopped", text: "" };

  function view(schedule: Schedule): ScheduleView {
    const running = isRunning(schedule);
    if (!schedule.run || running) return { ...schedule, running };
    const { n, startedAt, outcome } = interruptedRun(schedule.id, schedule.run);
    return { ...schedule, running, lastRun: { n, at: startedAt, outcome } };
  }

  return {
    list: (): ScheduleView[] => read().map(view),

    create: (input: NewSchedule, now = Date.now()): Promise<ScheduleView> => {
      const prompt = input.prompt.trim();
      if (!prompt) throw new Error("Missing the prompt to run.");
      if (prompt.startsWith("/")) throw new Error("The prompt cannot start with /: commands cannot be scheduled.");
      if (input.autoDestroy && input.reuseTab) throw new Error("--auto-destroy and --reuse-tab are mutually exclusive: the first closes the tab, the second reuses it.");
      const cadence = parseCadence(input.cadence, now);
      return mutate((schedules) => {
        const schedule: Schedule = {
          ...input,
          id: randomBytes(4).toString("hex"),
          prompt,
          cadence: cadence.text,
          status: "active",
          anchorAt: now,
          nextRunAt: nextRun(cadence, now, now),
          runs: 0,
        };
        schedules.push(schedule);
        return view(schedule);
      });
    },

    pause: (prefix: string): Promise<ScheduleView> =>
      mutate((schedules) => {
        const schedule = find(schedules, prefix);
        if (schedule.status !== "active") throw new Error(`Schedule ${schedule.id} is already ${schedule.status === "done" ? "done" : "paused"}.`);
        schedule.status = "paused";
        schedule.nextRunAt = null;
        return view(schedule);
      }),

    resume: (prefix: string, now = Date.now()): Promise<ScheduleView> =>
      mutate((schedules) => {
        const schedule = find(schedules, prefix);
        if (schedule.status === "active") throw new Error(`Schedule ${schedule.id} is already active.`);
        if (schedule.status === "done") throw new Error(`Schedule ${schedule.id} is done: to run it again, change the cadence with edit.`);
        try {
          schedule.nextRunAt = nextRun(parseCadence(schedule.cadence, now), schedule.anchorAt, now);
        } catch (err: any) {
          throw new Error(`${err.message} Change the cadence with edit.`);
        }
        schedule.status = "active";
        return view(schedule);
      }),

    edit: (prefix: string, text: string, now = Date.now()): Promise<ScheduleView> => {
      const cadence = parseCadence(text, now);
      return mutate((schedules) => {
        const schedule = find(schedules, prefix);
        schedule.cadence = cadence.text;
        schedule.anchorAt = now;
        if (schedule.status === "done") schedule.status = "active";
        schedule.nextRunAt = schedule.status === "paused" ? null : nextRun(cadence, now, now);
        return view(schedule);
      });
    },

    remove: (prefix: string): Promise<string> =>
      mutate((schedules) => {
        const schedule = find(schedules, prefix);
        schedules.splice(schedules.indexOf(schedule), 1);
        fs.rmSync(runsFile(schedule.id), { force: true });
        fs.rmSync(tabFile(schedule.id), { force: true });
        return schedule.id;
      }),

    // Newest first; the running one, or one left half-done when MIKROBO exited, is not in the file yet.
    history(prefix: string): { schedule: ScheduleView; runs: RunRecord[] } {
      const schedule = view(find(read(), prefix));
      const runs: RunRecord[] = readRuns(schedule.id);
      if (schedule.run && !runs.some((r) => r.n === schedule.run!.n)) {
        const { n, startedAt, session } = schedule.run;
        runs.push({ n, startedAt, session, outcome: schedule.running ? "running" : "stopped", text: "" });
      }
      return { schedule, runs: runs.reverse() };
    },

    // With --reuse-tab the schedule belongs to the instance holding the tab open, as long as it renews it.
    holdTab(id: string): void {
      fs.mkdirSync(path.dirname(tabFile(id)), { recursive: true });
      fs.writeFileSync(tabFile(id), String(process.pid));
    },

    // Whoever advances nextRunAt under lock is the only one to run it: two instances never launch the same run.
    async claimDue(workspace: string, isTabBusy: (schedule: Schedule) => boolean, now = Date.now()): Promise<Schedule[]> {
      const isDue = (s: Schedule) =>
        s.workspace === workspace && s.status === "active" && s.nextRunAt !== null && s.nextRunAt <= now && !(s.reuseTab && isTabHeldElsewhere(s));
      const isBlocked = (s: Schedule) => isRunning(s) || isTabBusy(s);
      const isWaiting = (s: Schedule) => isOneShot(s.cadence) && isBlocked(s);
      if (!read().some((s) => isDue(s) && !isWaiting(s))) return [];

      return mutate((schedules) => {
        const claimed: Schedule[] = [];
        for (const schedule of schedules.filter(isDue)) {
          const blocked = isBlocked(schedule);
          if (isOneShot(schedule.cadence)) {
            if (blocked) continue;
            schedule.status = "done";
            schedule.nextRunAt = null;
          } else {
            const late = now - schedule.nextRunAt! > LATE_MS;
            schedule.nextRunAt = nextRun(parseCadence(schedule.cadence, now), schedule.anchorAt, now);
            if (late || blocked) continue;
          }
          if (schedule.run) recordRun(schedule, interruptedRun(schedule.id, schedule.run));
          schedule.run = { n: ++schedule.runs, pid: process.pid, startedAt: now };
          ownRuns.add(runKey(schedule.id, schedule.run.n));
          claimed.push(structuredClone(schedule));
        }
        return claimed;
      });
    },

    attachSession: (id: string, n: number, session: string): Promise<void> =>
      mutate((schedules) => {
        const run = schedules.find((s) => s.id === id)?.run;
        if (run?.n === n) run.session = session;
      }),

    async finish(id: string, n: number, result: { outcome: Outcome; text: string; session?: string }, now = Date.now()): Promise<void> {
      await mutate((schedules) => {
        const schedule = schedules.find((s) => s.id === id);
        if (schedule?.run?.n !== n) return;
        recordRun(schedule, { n, startedAt: schedule.run.startedAt, endedAt: now, ...result });
      });
      ownRuns.delete(runKey(id, n));
    },
  };
}

export const schedules = createStore(DATA_DIR);
