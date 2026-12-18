import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionSummary } from "./protocol.js";
import { dayLabel, previousSessions } from "./previous.js";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date(2026, 11, 18, 15, 0).getTime();
const session = (id: string, updatedAt: number, openIn: string | null = null): SessionSummary => ({ id, startedAt: "", turns: 1, preview: id, updatedAt, openIn });

test("previousSessions keeps the last seven days, without the sessions already open in a tab, newest first", () => {
  const list = [session("old", now - 8 * DAY), session("week", now - 7 * DAY), session("open", now - DAY, "t1"), session("new", now - 1000), session("mid", now - 3 * DAY)];
  assert.deepEqual(previousSessions(list, now).map((s) => s.id), ["new", "mid", "week"]);
  assert.deepEqual(previousSessions(list, now, 2).map((s) => s.id), ["new"]);
});

test("dayLabel says today, yesterday, then the weekday, by calendar day", () => {
  assert.equal(dayLabel(new Date(2026, 11, 18, 0, 5).getTime(), now), "today");
  assert.equal(dayLabel(new Date(2026, 11, 17, 23, 59).getTime(), now), "yesterday");
  assert.equal(dayLabel(new Date(2026, 11, 15, 12).getTime(), now), "Tuesday");
});
