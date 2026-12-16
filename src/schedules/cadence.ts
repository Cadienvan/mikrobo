const DURATION_UNITS = ["s", "m", "h", "d", "w", "mo", "y"] as const;
type Unit = (typeof DURATION_UNITS)[number];

type CronFields = { minutes: number[]; hours: number[]; days: number[]; months: number[]; weekdays: number[]; eitherDay: boolean };

export type Cadence =
  | { kind: "interval"; text: string; every: number; unit: Unit }
  | { kind: "cron"; text: string; fields: CronFields }
  | { kind: "once"; text: string; at: number };

export type ScheduleRequest = { cadence: string; prompt: string; autoDestroy: boolean; reuseTab: boolean };

const ELAPSED_MS: Partial<Record<Unit, number>> = { s: 1000, m: 60_000, h: 3_600_000 };
const DAY_MS = 86_400_000;
const CRON_SEARCH_DAYS = 9 * 366; // un 29 febbraio può distare 8 anni

export const CADENCE_HELP = "Usa una durata (`30s`, `5m`, `3h`, `4d`, `5w`, `2mo`, `1y`), un orario (`15:00`), una data (`2026-12-24 15:00`) o un cron a 5 campi (`0 15 * * *`).";

const invalid = (text: string) => new Error(`Cadenza non valida: ${text || "(mancante)"}. ${CADENCE_HELP}`);

const CRON_START = /^[\d*,\/-]+(?:[ \t]+[\d*,\/-]+){4}(?=\s|$)/;
const DATE_START = /^\d{4}-\d{2}-\d{2}[ \t]+\d{1,2}:\d{2}(?=\s|$)/;
const FLAG_START = /^--(auto-destroy|reuse-tab)(?=\s|$)\s*/;

function takeCadence(text: string): { cadence: string; rest: string } {
  const cron = text.match(CRON_START)?.[0];
  if (cron) {
    const sixth = text.slice(cron.length).match(/^[ \t]+([\d*,\/-]+)(?=\s|$)/)?.[1];
    if (sixth?.includes("*")) throw new Error("I cron hanno 5 campi (minuti ore giorno mese giorno-settimana): i secondi non sono supportati.");
  }
  const cadence = cron ?? text.match(DATE_START)?.[0] ?? text.match(/^\S*/)![0];
  return { cadence, rest: text.slice(cadence.length) };
}

// Le opzioni valgono solo accanto alla cadenza: più avanti sono testo del prompt.
export function splitRequest(raw: string): ScheduleRequest {
  let rest = raw.trim();
  const flags = new Set<string>();
  const takeFlags = () => {
    for (let match = rest.match(FLAG_START); match; match = rest.match(FLAG_START)) {
      flags.add(match[1]);
      rest = rest.slice(match[0].length);
    }
  };
  takeFlags();
  const taken = takeCadence(rest);
  rest = taken.rest.trimStart();
  takeFlags();
  return { cadence: taken.cadence, prompt: rest.trim(), autoDestroy: flags.has("auto-destroy"), reuseTab: flags.has("reuse-tab") };
}

const pad = (value: number) => String(value).padStart(2, "0");

export function formatLocal(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const once = (at: number): Cadence => ({ kind: "once", at, text: formatLocal(at) });

function parseTime(text: string, now: number): Cadence {
  const [hour, minute] = text.split(":").map(Number);
  if (hour > 23 || minute > 59) throw new Error(`Orario non valido: ${text}.`);
  const today = new Date(now);
  const at = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, hour, minute).getTime();
  return once(at(0) > now ? at(0) : at(1));
}

function parseDate(text: string, now: number): Cadence {
  const [year, month, day, hour, minute] = text.split(/[-\s:]+/).map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  const same =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && date.getHours() === hour && date.getMinutes() === minute;
  if (!same) throw new Error(`Data inesistente: ${text}.`);
  if (date.getTime() <= now) throw new Error(`La data è già passata: ${text}.`);
  return once(date.getTime());
}

function parseField(field: string, name: string, min: number, max: number): number[] {
  const values = new Set<number>();
  for (const part of field.split(",")) {
    const match = part.match(/^(?:(\*)|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/);
    if (!match) throw new Error(`Cron non valido: "${part}" nel campo ${name}.`);
    const [, star, first, last, step] = match;
    if (step !== undefined && !star && last === undefined) throw new Error(`Cron non valido: "${part}" nel campo ${name}, il passo richiede * o un intervallo.`);
    const from = star ? min : Number(first);
    const to = star ? max : Number(last ?? first);
    const by = Number(step ?? 1);
    if (from < min || to > max || from > to || by === 0) throw new Error(`Cron non valido: "${part}" nel campo ${name} (valori ammessi ${min}-${max}).`);
    for (let value = from; value <= to; value += by) values.add(value);
  }
  return [...values].sort((a, b) => a - b);
}

function parseCron(text: string, now: number): Cadence {
  const parts = text.split(/\s+/);
  const [minute, hour, day, month, weekday] = parts;
  const cadence: Cadence = {
    kind: "cron",
    text: parts.join(" "),
    fields: {
      minutes: parseField(minute, "minuti", 0, 59),
      hours: parseField(hour, "ore", 0, 23),
      days: parseField(day, "giorno", 1, 31),
      months: parseField(month, "mese", 1, 12),
      weekdays: [...new Set(parseField(weekday, "giorno della settimana", 0, 7).map((d) => d % 7))],
      // Regola di cron: se giorno del mese e della settimana sono entrambi ristretti, ne basta uno.
      eitherDay: !day.startsWith("*") && !weekday.startsWith("*"),
    },
  };
  if (nextCron(cadence.fields, now) === null) throw new Error(`Questo cron non scatta mai: ${cadence.text}.`);
  return cadence;
}

function nextCron({ minutes, hours, days, months, weekdays, eitherDay }: CronFields, now: number): number | null {
  const start = new Date(now);
  for (let offset = 0; offset <= CRON_SEARCH_DAYS; offset++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
    if (!months.includes(day.getMonth() + 1)) continue;
    const byDay = days.includes(day.getDate());
    const byWeekday = weekdays.includes(day.getDay());
    if (eitherDay ? !byDay && !byWeekday : !byDay || !byWeekday) continue;

    let next = Infinity;
    for (const hour of hours) {
      for (const minute of minutes) {
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime();
        if (at > now && at < next) next = at;
      }
    }
    if (next !== Infinity) return next;
  }
  return null;
}

// Sempre a partire dall'origine: 31 gennaio + 1 mese è il 28 febbraio, + 2 mesi è di nuovo il 31 marzo.
function addCalendar(anchor: number, count: number, unit: Unit): number {
  const d = new Date(anchor);
  const time = [d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()] as const;
  if (unit === "d" || unit === "w") {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + count * (unit === "w" ? 7 : 1), ...time).getTime();
  }
  const month = d.getMonth() + count * (unit === "y" ? 12 : 1);
  const lastDay = new Date(d.getFullYear(), month + 1, 0).getDate();
  return new Date(d.getFullYear(), month, Math.min(d.getDate(), lastDay), ...time).getTime();
}

function nextInterval(every: number, unit: Unit, anchor: number, now: number): number {
  const elapsed = ELAPSED_MS[unit];
  if (elapsed) {
    const step = every * elapsed;
    return anchor + (Math.max(0, Math.floor((now - anchor) / step)) + 1) * step;
  }
  const approxDays = { d: 1, w: 7, mo: 31, y: 366 }[unit as "d" | "w" | "mo" | "y"];
  let turn = Math.max(1, Math.floor((now - anchor) / (every * approxDays * DAY_MS)) - 1);
  while (addCalendar(anchor, turn * every, unit) <= now) turn++;
  return addCalendar(anchor, turn * every, unit);
}

export function parseCadence(input: string, now: number): Cadence {
  const text = input.trim();
  const duration = text.match(/^(\d+)(s|mo|m|h|d|w|y)$/);
  if (duration) {
    const every = Number(duration[1]);
    const unit = duration[2] as Unit;
    if (every === 0) throw new Error("La durata deve essere maggiore di zero.");
    if (Number.isNaN(new Date(nextInterval(every, unit, now, now)).getTime())) throw new Error(`Durata troppo lunga: ${text}.`);
    return { kind: "interval", text: `${every}${unit}`, every, unit };
  }
  if (/^\d{1,2}:\d{2}$/.test(text)) return parseTime(text, now);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error(`Manca l'orario: ${text} 15:00.`);
  if (text.match(DATE_START)?.[0] === text) return parseDate(text, now);
  if (text.match(CRON_START)?.[0] === text) return parseCron(text, now);
  throw invalid(text);
}

// Strettamente dopo `now`. Le cadenze ricorrenti contano dall'origine, così non si spostano a ogni esecuzione.
export function nextRun(cadence: Cadence, anchor: number, now: number): number {
  if (cadence.kind === "once") return cadence.at;
  if (cadence.kind === "interval") return nextInterval(cadence.every, cadence.unit, anchor, now);
  const next = nextCron(cadence.fields, now);
  if (next === null) throw new Error(`Questo cron non scatta mai: ${cadence.text}.`);
  return next;
}
