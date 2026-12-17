import type { Range } from "./store.js";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

// A local calendar day as the start of that day, in ms.
function dayStart(text: string, flag: string): number {
  const match = DAY.exec(text);
  const date = match && new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (!match || !date || date.getMonth() !== Number(match[2]) - 1) throw new Error(`Invalid date for ${flag}: "${text}". Use YYYY-MM-DD.`);
  return date.getTime();
}

const nextDay = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};

// "from" and "to" are local days, both included: the interval is [start of from, start of the day after to).
export function toRange(from?: string, to?: string): Range {
  const range: Range = {};
  if (from) range.from = dayStart(from, "--from");
  if (to) range.to = nextDay(dayStart(to, "--to"));
  if (range.from !== undefined && range.to !== undefined && range.from >= range.to) throw new Error("--from is after --to.");
  return range;
}
