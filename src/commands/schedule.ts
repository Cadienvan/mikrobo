import { splitRequest } from "../schedules/cadence.js";
import { RunRecord, ScheduleView, schedules } from "../schedules/store.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { Command } from "./models.js";

const USAGE = "/schedule [--auto-destroy | --reuse-tab] <cadenza> <prompt>";
const PREVIEW_CHARS = 60;

const OUTCOMES: Record<RunRecord["outcome"], string> = {
  ok: "ok",
  error: "errore",
  stopped: "interrotta",
  limit: "limite di passi",
  running: "in corso",
};
const STATUSES: Record<ScheduleView["status"], string> = { active: "attivo", paused: "sospeso", done: "concluso" };

const formatDate = (at: number) => new Date(at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "medium" });

function preview(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW_CHARS ? `${flat.slice(0, PREVIEW_CHARS)}…` : flat;
}

function describe(s: ScheduleView): string {
  return [
    `- \`${s.id}\``,
    `\`${s.cadence}\``,
    s.running ? `${STATUSES[s.status]}, in corso` : STATUSES[s.status],
    ...(s.nextRunAt ? [`prossima ${formatDate(s.nextRunAt)}`] : []),
    ...(s.lastRun ? [`ultima #${s.lastRun.n} ${OUTCOMES[s.lastRun.outcome]}`] : []),
    ...(s.autoDestroy ? ["auto-destroy"] : []),
    ...(s.reuseTab ? ["reuse-tab"] : []),
    ...(s.workspace === WORKSPACE ? [] : [`cartella ${s.workspace}`]),
    preview(s.prompt),
  ].join(" · ");
}

function duration({ startedAt, endedAt }: RunRecord): string {
  if (!endedAt) return "";
  const seconds = Math.round((endedAt - startedAt) / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

const describeRun = (r: RunRecord) =>
  [`#${r.n}`, formatDate(r.startedAt), duration(r), OUTCOMES[r.outcome], r.session ? `sessione \`${r.session}\`` : ""].filter(Boolean).join(" · ");

function showRuns(id: string, wanted: string): string {
  const { schedule, runs } = schedules.history(id);
  if (!wanted) {
    if (!runs.length) return `Lo schedule ${schedule.id} non è ancora stato eseguito.`;
    const rows = runs.map((r) => `- ${describeRun(r)}${r.text ? ` · ${preview(r.text)}` : ""}`);
    return `Esecuzioni di \`${schedule.id}\`:\n${rows.join("\n")}\n\nUsa \`/schedule runs ${schedule.id} <numero>\` per il risultato completo.`;
  }
  const run = runs.find((r) => String(r.n) === wanted.replace(/^#/, ""));
  if (!run) throw new Error(`Esecuzione non trovata: ${wanted}. Si conservano le ultime 100.`);
  return `${describeRun(run)}\n\n${run.text || "(nessun risultato)"}`;
}

export const schedule: Command = {
  name: "schedule",
  description: "Pianifica un prompt, che parte da solo in una nuova conversazione, o gestisce quelli pianificati",
  usage: `${USAGE} | pause|resume|delete <id> | edit <id> <cadenza> | runs <id> [numero]`,
  details: [
    "`/schedule`: tutti gli schedule, con stato e prossima esecuzione",
    "durate, si ripetono: `30s`, `5m` (minuti), `3h`, `4d`, `5w`, `2mo` (mesi), `1y`",
    "orario o data, una volta sola: `15:00`, `2026-12-24 15:00`",
    "cron a 5 campi: `0 15 * * *` è ogni giorno alle 15:00",
    "`--auto-destroy`: a lavoro finito la tab si chiude; la sessione resta nello storico",
    "`--reuse-tab`: se la tab dello schedule è ancora aperta il prompt prosegue lì, con il contesto precedente",
    "`/schedule pause|resume|delete <id>`, `/schedule edit <id> <cadenza>`: basta un prefisso dell'id",
    "`/schedule runs <id>`: esecuzioni passate; con un numero, il risultato completo",
    "parte solo se MIKROBO è attivo nella cartella in cui lo schedule è stato creato",
  ],
  ephemeral: true,
  async run(args, { conversation }) {
    const [, action = "", rest = ""] = args.trim().match(/^(\S*)\s*([\s\S]*)$/)!;

    if (!action) {
      const all = schedules.list();
      return all.length ? `Schedule:\n${all.map(describe).join("\n")}` : `Nessuno schedule. Creane uno con \`${USAGE}\`.`;
    }

    const [, id = "", extra = ""] = rest.match(/^(\S*)\s*([\s\S]*)$/)!;
    if (["pause", "resume", "delete"].includes(action)) {
      if (!id || extra) throw new Error(`Usa \`/schedule ${action} <id>\`.`);
      if (action === "delete") return `Schedule ${await schedules.remove(id)} eliminato.`;
      if (action === "pause") return `Schedule ${(await schedules.pause(id)).id} sospeso.`;
      const resumed = await schedules.resume(id);
      return `Schedule ${resumed.id} riattivato: prossima esecuzione ${formatDate(resumed.nextRunAt!)}.`;
    }
    if (action === "edit") {
      if (!id || !extra) throw new Error("Usa `/schedule edit <id> <cadenza>`.");
      const edited = await schedules.edit(id, extra);
      return `Schedule ${edited.id}: \`${edited.cadence}\`, ${edited.nextRunAt ? `prossima esecuzione ${formatDate(edited.nextRunAt)}` : "ancora sospeso"}.`;
    }
    if (action === "runs") {
      if (!id || /\s/.test(extra)) throw new Error("Usa `/schedule runs <id> [numero]`.");
      return showRuns(id, extra);
    }

    const created = await schedules.create({
      ...splitRequest(args),
      workspace: WORKSPACE,
      model: conversation.model,
      effort: conversation.effort,
      tier: conversation.chosenTier,
    });
    return `Schedule \`${created.id}\` creato: prossima esecuzione ${formatDate(created.nextRunAt!)}.`;
  },
};
