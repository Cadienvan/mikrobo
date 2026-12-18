import type { Suggestion } from "./protocol.js";

export type SlashToken = { start: number; query: string; atStart: boolean };

const LIMIT = 30; // the menu scrolls

// The "/word" the caret is at the end of, where a word starts after a space or at the beginning.
export function slashToken(text: string, caret: number): SlashToken | null {
  const before = text.slice(0, caret);
  const match = before.match(/(^|\s)\/([^\s/]*)$/);
  if (!match) return null;
  const start = before.length - match[2].length - 1;
  return { start, query: match[2].toLowerCase(), atStart: before.slice(0, start).trim() === "" };
}

// A command only runs at the start of a message, so in the middle of the text only skills are offered.
// Names that begin with what was typed come first.
export function matches(all: Suggestion[], token: SlashToken): Suggestion[] {
  const pool = token.atStart ? all : all.filter((s) => s.kind === "skill");
  const starts = pool.filter((s) => s.name.startsWith(token.query));
  const contains = pool.filter((s) => !s.name.startsWith(token.query) && s.name.includes(token.query));
  return [...starts, ...contains].slice(0, LIMIT);
}

export function applySuggestion(text: string, token: SlashToken, caret: number, name: string): { text: string; caret: number } {
  const inserted = `/${name} `;
  const rest = text.slice(caret).replace(/^ /, "");
  return { text: text.slice(0, token.start) + inserted + rest, caret: token.start + inserted.length };
}

// While the message is just "/name" or "/name ", what to show after it: the command's or skill's arguments.
export function argumentHint(text: string, all: Suggestion[]): string | null {
  const match = text.match(/^\/(\S+)( ?)$/);
  const hint = match && all.find((s) => s.name === match[1])?.hint;
  return hint ? `${match![2] ? "" : " "}${hint}` : null;
}

export type MentionToken = { start: number; query: string };

// The "@path" the caret is at the end of, where it starts after a space or at the beginning.
export function mentionToken(text: string, caret: number): MentionToken | null {
  const before = text.slice(0, caret);
  const match = before.match(/(^|\s)@([^\s@]*)$/);
  if (!match) return null;
  return { start: before.length - match[2].length - 1, query: match[2].toLowerCase() };
}

// Files whose name starts with what was typed come first, then those whose path contains it.
export function matchFiles(files: string[], query: string): string[] {
  const name = (file: string) => file.slice(file.lastIndexOf("/") + 1).toLowerCase();
  const starts = files.filter((f) => name(f).startsWith(query));
  const contains = files.filter((f) => !name(f).startsWith(query) && f.toLowerCase().includes(query));
  return [...starts, ...contains].slice(0, LIMIT);
}

export function applyMention(text: string, token: MentionToken, caret: number, file: string): { text: string; caret: number } {
  const inserted = `@${file} `;
  const rest = text.slice(caret).replace(/^ /, "");
  return { text: text.slice(0, token.start) + inserted + rest, caret: token.start + inserted.length };
}
