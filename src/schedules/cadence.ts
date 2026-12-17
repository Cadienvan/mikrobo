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
const CRON_SEARCH_DAYS = 9 * 366; // a February 29 can be 8 years away

export const CADENCE_HELP = "Use a duration (`30s`, `5m`, `3h`, `4d`, `5w`, `2mo`, `1y`), a time (`15:00`), a date (`2026-12-24 15:00`) or a 5-field cron (`0 15 * * *`).";

const invalid = (text: string) => new Error(`Invalid cadence: ${text || "(missing)"}. ${CADENCE_HELP}`);

const CRON_START = /^[\d*,\/-]+(?:[ \t]+[\d*,\/-]+){4}(?=\s|$)/;
const DATE_START = /^\d{4}-\d{2}-\d{2}[ \t]+\d{1,2}:\d{2}(?=\s|$)/;
const FLAG_START = /^--(auto-destroy|reuse-tab)(?=\s|$)\s*/;

function takeCadence(text: string): { cadence: string; rest: string } {
  const cron = text.match(CRON_START)?.[0];
  if (cron) {
    const sixth = text.slice(cron.length).match(/^[ \t]+([\d*,\/-]+)(?=\s|$)/)?.[1];
    if (sixth?.includes("*")) throw new Error("Cron has 5 fields (minute hour day month weekday): seconds are not supported.");
  }
  const cadence = cron ?? text.match(DATE_START)?.[0] ?? text.match(/^\S*/)![0];
  return { cadence, rest: text.slice(cadence.length) };
}

// Flags count only next to the cadence: further on they are prompt text.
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
  if (hour > 23 || minute > 59) throw new Error(`Invalid time: ${text}.`);
  const today = new Date(now);
  const at = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, hour, minute).getTime();
  return once(at(0) > now ? at(0) : at(1));
}

function parseDate(text: string, now: number): Cadence {
  const [year, month, day, hour, minute] = text.split(/[-\s:]+/).map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  const same =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && date.getHours() === hour && date.getMinutes() === minute;
  if (!same) throw new Error(`Nonexistent date: ${text}.`);
  if (date.getTime() <= now) throw new Error(`The date has already passed: ${text}.`);
  return once(date.getTime());
}

function parseField(field: string, name: string, min: number, max: number): number[] {
  const values = new Set<number>();
  for (const part of field.split(",")) {
    const match = part.match(/^(?:(\*)|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/);
    if (!match) throw new Error(`Invalid cron: "${part}" in the ${name} field.`);
    const [, star, first, last, step] = match;
    if (step !== undefined && !star && last === undefined) throw new Error(`Invalid cron: "${part}" in the ${name} field, a step requires * or a range.`);
    const from = star ? min : Number(first);
    const to = star ? max : Number(last ?? first);
    const by = Number(step ?? 1);
    if (from < min || to > max || from > to || by === 0) throw new Error(`Invalid cron: "${part}" in the ${name} field (allowed values ${min}-${max}).`);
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
      minutes: parseField(minute, "minute", 0, 59),
      hours: parseField(hour, "hour", 0, 23),
      days: parseField(day, "day", 1, 31),
      months: parseField(month, "month", 1, 12),
      weekdays: [...new Set(parseField(weekday, "weekday", 0, 7).map((d) => d % 7))],
      // Cron rule: if both day of month and day of week are restricted, either one is enough.
      eitherDay: !day.startsWith("*") && !weekday.startsWith("*"),
    },
  };
  if (nextCron(cadence.fields, now) === null) throw new Error(`This cron never fires: ${cadence.text}.`);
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

// Always counted from the anchor: January 31 + 1 month is February 28, + 2 months is March 31 again.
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
    if (every === 0) throw new Error("The duration must be greater than zero.");
    if (Number.isNaN(new Date(nextInterval(every, unit, now, now)).getTime())) throw new Error(`Duration too long: ${text}.`);
    return { kind: "interval", text: `${every}${unit}`, every, unit };
  }
  if (/^\d{1,2}:\d{2}$/.test(text)) return parseTime(text, now);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error(`Missing time: ${text} 15:00.`);
  if (text.match(DATE_START)?.[0] === text) return parseDate(text, now);
  if (text.match(CRON_START)?.[0] === text) return parseCron(text, now);
  throw invalid(text);
}

// Strictly after `now`. Recurring cadences count from the anchor, so they do not drift with each run.
export function nextRun(cadence: Cadence, anchor: number, now: number): number {
  if (cadence.kind === "once") return cadence.at;
  if (cadence.kind === "interval") return nextInterval(cadence.every, cadence.unit, anchor, now);
  const next = nextCron(cadence.fields, now);
  if (next === null) throw new Error(`This cron never fires: ${cadence.text}.`);
  return next;
}
