import { effective } from "../agents/model.js";
import { splitRequest } from "../schedules/cadence.js";
import { RunRecord, ScheduleView, schedules } from "../schedules/store.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { Command } from "./models.js";

const USAGE = "/schedule [--auto-destroy | --reuse-tab] <cadence> <prompt>";
const PREVIEW_CHARS = 60;

const OUTCOMES: Record<RunRecord["outcome"], string> = {
  ok: "ok",
  error: "error",
  stopped: "stopped",
  limit: "step limit",
  running: "running",
};
const STATUSES: Record<ScheduleView["status"], string> = { active: "active", paused: "paused", done: "done" };

const formatDate = (at: number) => new Date(at).toLocaleString("en-US", { dateStyle: "short", timeStyle: "medium" });

function preview(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW_CHARS ? `${flat.slice(0, PREVIEW_CHARS)}…` : flat;
}

function describe(s: ScheduleView): string {
  return [
    `- \`${s.id}\``,
    `\`${s.cadence}\``,
    s.running ? `${STATUSES[s.status]}, running` : STATUSES[s.status],
    ...(s.nextRunAt ? [`next ${formatDate(s.nextRunAt)}`] : []),
    ...(s.lastRun ? [`last #${s.lastRun.n} ${OUTCOMES[s.lastRun.outcome]}`] : []),
    ...(s.autoDestroy ? ["auto-destroy"] : []),
    ...(s.reuseTab ? ["reuse-tab"] : []),
    ...(s.workspace === WORKSPACE ? [] : [`folder ${s.workspace}`]),
    preview(s.prompt),
  ].join(" · ");
}

function duration({ startedAt, endedAt }: RunRecord): string {
  if (!endedAt) return "";
  const seconds = Math.round((endedAt - startedAt) / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

const describeRun = (r: RunRecord) =>
  [`#${r.n}`, formatDate(r.startedAt), duration(r), OUTCOMES[r.outcome], r.session ? `session \`${r.session}\`` : ""].filter(Boolean).join(" · ");

function showRuns(id: string, wanted: string): string {
  const { schedule, runs } = schedules.history(id);
  if (!wanted) {
    if (!runs.length) return `Schedule ${schedule.id} has not run yet.`;
    const rows = runs.map((r) => `- ${describeRun(r)}${r.text ? ` · ${preview(r.text)}` : ""}`);
    return `Runs of \`${schedule.id}\`:\n${rows.join("\n")}\n\nUse \`/schedule runs ${schedule.id} <number>\` for the full result.`;
  }
  const run = runs.find((r) => String(r.n) === wanted.replace(/^#/, ""));
  if (!run) throw new Error(`Run not found: ${wanted}. Only the last 100 are kept.`);
  return `${describeRun(run)}\n\n${run.text || "(no result)"}`;
}

export const schedule: Command = {
  name: "schedule",
  description: "Schedule a prompt to start on its own in a new conversation, or manage scheduled ones",
  usage: `${USAGE} | pause|resume|delete <id> | edit <id> <cadence> | runs <id> [number]`,
  details: [
    "`/schedule`: all schedules, with status and next run",
    "durations, repeating: `30s`, `5m` (minutes), `3h`, `4d`, `5w`, `2mo` (months), `1y`",
    "time or date, once: `15:00`, `2026-12-24 15:00`",
    "5-field cron: `0 15 * * *` is every day at 15:00",
    "`--auto-destroy`: the tab closes when the work is done; the session stays in the history",
    "`--reuse-tab`: if the schedule's tab is still open the prompt continues there, with the previous context",
    "`/schedule pause|resume|delete <id>`, `/schedule edit <id> <cadence>`: a prefix of the id is enough",
    "`/schedule runs <id>`: past runs; with a number, the full result",
    "runs only if MIKROBO is running in the folder where the schedule was created",
  ],
  ephemeral: true,
  async run(args, { conversation }) {
    const [, action = "", rest = ""] = args.trim().match(/^(\S*)\s*([\s\S]*)$/)!;

    if (!action) {
      const all = schedules.list();
      return all.length ? `Schedule:\n${all.map(describe).join("\n")}` : `No schedules. Create one with \`${USAGE}\`.`;
    }

    const [, id = "", extra = ""] = rest.match(/^(\S*)\s*([\s\S]*)$/)!;
    if (["pause", "resume", "delete"].includes(action)) {
      if (!id || extra) throw new Error(`Use \`/schedule ${action} <id>\`.`);
      if (action === "delete") return `Schedule ${await schedules.remove(id)} deleted.`;
      if (action === "pause") return `Schedule ${(await schedules.pause(id)).id} paused.`;
      const resumed = await schedules.resume(id);
      return `Schedule ${resumed.id} resumed: next run ${formatDate(resumed.nextRunAt!)}.`;
    }
    if (action === "edit") {
      if (!id || !extra) throw new Error("Use `/schedule edit <id> <cadence>`.");
      const edited = await schedules.edit(id, extra);
      return `Schedule ${edited.id}: \`${edited.cadence}\`, ${edited.nextRunAt ? `next run ${formatDate(edited.nextRunAt)}` : "still paused"}.`;
    }
    if (action === "runs") {
      if (!id || /\s/.test(extra)) throw new Error("Use `/schedule runs <id> [number]`.");
      return showRuns(id, extra);
    }

    const created = await schedules.create({
      ...splitRequest(args),
      workspace: WORKSPACE,
      ...effective(conversation),
      tier: conversation.chosenTier,
    });
    return `Schedule \`${created.id}\` created: next run ${formatDate(created.nextRunAt!)}.`;
  },
};
