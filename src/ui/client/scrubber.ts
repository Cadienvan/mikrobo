import type { Run } from "./chains.js";
import type { TimelineItem } from "./session-state.js";

// How much of a long conversation is on the page: the newest rows when it opens, older ones a step at a time while scrolling up.
// New rows are added at the bottom without moving the start, so what is on screen never shifts.
export const FIRST_ROWS = 80;
export const MORE_ROWS = 60;
const JUMP_MARGIN = 6; // rows kept above a message reached from the scrubber, so it does not sit on the loading edge

export const firstShownRow = (total: number, shown: number): number => Math.max(0, total - shown);

// Where the page must start for the row at index to be on it.
export const startToReach = (index: number, from: number): number => Math.min(from, Math.max(0, index - JUMP_MARGIN));

const LABEL_WORDS = 5;
const LABEL_CHARS = 32;

// The first words of a message, to recognise it in the scrubber.
export function shortLabel(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const words = flat.split(" ").slice(0, LABEL_WORDS).join(" ");
  if (words.length > LABEL_CHARS) return `${words.slice(0, LABEL_CHARS).trimEnd()}…`;
  return words.length < flat.length ? `${words}…` : words;
}

export type Mark = { row: number; id: number; label: string; text: string };

// The user's messages among the rows, with the row they are in.
export function userMarks(rows: (TimelineItem | Run)[]): Mark[] {
  const marks: Mark[] = [];
  rows.forEach((row, index) => {
    if (row.kind === "message" && row.role === "user" && !row.text.startsWith("/")) marks.push({ row: index, id: row.id, label: shortLabel(row.text), text: row.text });
  });
  return marks;
}

export type PlacedMark = Mark & { top: number; labelled: boolean };

// Each mark at its row's share of the conversation; a label only where it does not run into the one above.
export function placeMarks(marks: Mark[], total: number, height: number, gap: number): PlacedMark[] {
  let lastLabel = -Infinity;
  return marks.map((mark) => {
    const top = total > 1 ? (mark.row * height) / (total - 1) : 0;
    const labelled = top - lastLabel >= gap;
    if (labelled) lastLabel = top;
    return { ...mark, top, labelled };
  });
}

// The mark closest to a point of the rail.
export function nearestMark<T extends { top: number }>(placed: T[], y: number): T | null {
  let best: T | null = null;
  for (const mark of placed) if (!best || Math.abs(mark.top - y) < Math.abs(best.top - y)) best = mark;
  return best;
}
