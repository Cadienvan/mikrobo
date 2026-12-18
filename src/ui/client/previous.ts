import type { SessionSummary } from "./protocol.js";

export const PREVIOUS_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

// The sessions of the last days that no tab shows: the sidebar offers them under "Previous", newest first.
export function previousSessions(sessions: SessionSummary[], now: number, days = PREVIOUS_DAYS): SessionSummary[] {
  return sessions.filter((s) => !s.openIn && now - s.updatedAt <= days * DAY_MS).sort((a, b) => b.updatedAt - a.updatedAt);
}

// "today", "yesterday", or the weekday: within a week that is enough to place it.
export function dayLabel(time: number, now: number): string {
  const day = (t: number) => {
    const d = new Date(t);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
  };
  const ago = day(now) - day(time);
  if (ago <= 0) return "today";
  if (ago === 1) return "yesterday";
  return new Date(time).toLocaleDateString("en-US", { weekday: "long" });
}
