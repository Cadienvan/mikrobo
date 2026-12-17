process.env.TZ = "Europe/Rome";

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatLocal, nextRun, parseCadence, splitRequest } from "./cadence.js";

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const HOUR = 3_600_000;

test("m is minutes and mo is months", () => {
  assert.deepEqual(parseCadence("5m", 0), { kind: "interval", text: "5m", every: 5, unit: "m" });
  assert.deepEqual(parseCadence("2mo", 0), { kind: "interval", text: "2mo", every: 2, unit: "mo" });
  const anchor = local(2026, 1, 15, 10);
  assert.equal(nextRun(parseCadence("5m", anchor), anchor, anchor), anchor + 5 * 60_000);
  assert.equal(nextRun(parseCadence("2mo", anchor), anchor, anchor), local(2026, 3, 15, 10));
});

test("every duration unit is recognised", () => {
  for (const unit of ["s", "m", "h", "d", "w", "mo", "y"]) {
    assert.deepEqual(parseCadence(`3${unit}`, 0), { kind: "interval", text: `3${unit}`, every: 3, unit });
  }
});

test("invalid durations are rejected", () => {
  for (const text of ["0s", "0mo", "5M", "5H", "-5m", "1.5h", "5x", "m", "", "5 m"]) {
    assert.throws(() => parseCadence(text, 0), /Invalid cadence|greater than zero/, text);
  }
  assert.throws(() => parseCadence("99999999999y", 0), /too long/);
});

test("seconds, minutes and hours count the milliseconds elapsed since the anchor", () => {
  const anchor = local(2026, 5, 1, 8);
  assert.equal(nextRun(parseCadence("10s", anchor), anchor, anchor + 25_000), anchor + 30_000);
  assert.equal(nextRun(parseCadence("5m", anchor), anchor, anchor + 5 * 60_000), anchor + 10 * 60_000);
  assert.equal(nextRun(parseCadence("2h", anchor), anchor, anchor + HOUR), anchor + 2 * HOUR);
});

test("1mo from January 31 lands at the end of February and then goes back to March 31", () => {
  const anchor = local(2026, 1, 31, 10);
  const cadence = parseCadence("1mo", anchor);
  const feb = nextRun(cadence, anchor, anchor);
  assert.equal(formatLocal(feb), "2026-02-28 10:00");
  const mar = nextRun(cadence, anchor, feb);
  assert.equal(formatLocal(mar), "2026-03-31 10:00");
  assert.equal(formatLocal(nextRun(cadence, anchor, mar)), "2026-04-30 10:00");
  assert.equal(formatLocal(nextRun(cadence, anchor, local(2026, 4, 30, 10))), "2026-05-31 10:00");
});

test("1y from a February 29 lands on the 28th and goes back to the 29th in the leap year", () => {
  const anchor = local(2024, 2, 29, 12);
  const cadence = parseCadence("1y", anchor);
  assert.equal(formatLocal(nextRun(cadence, anchor, anchor)), "2025-02-28 12:00");
  assert.equal(formatLocal(nextRun(cadence, anchor, local(2027, 6, 1))), "2028-02-29 12:00");
});

test("the next run is always strictly after now, even many periods from the anchor", () => {
  const anchor = local(2020, 1, 1, 9);
  const cadence = parseCadence("1w", anchor);
  const now = local(2026, 12, 16, 9);
  const next = nextRun(cadence, anchor, now);
  assert.ok(next > now);
  assert.equal(formatLocal(next), "2026-12-23 09:00");
});

test("1d keeps the local time across the switch to daylight saving time, 24h does not", () => {
  const anchor = local(2026, 3, 28, 12);
  const daily = nextRun(parseCadence("1d", anchor), anchor, anchor);
  assert.equal(formatLocal(daily), "2026-03-29 12:00");
  assert.equal(daily - anchor, 23 * HOUR);
  const hours = nextRun(parseCadence("24h", anchor), anchor, anchor);
  assert.equal(formatLocal(hours), "2026-03-29 13:00");
});

test("1d keeps the local time across the switch back to standard time", () => {
  const anchor = local(2026, 10, 24, 12);
  const next = nextRun(parseCadence("1d", anchor), anchor, anchor);
  assert.equal(formatLocal(next), "2026-10-25 12:00");
  assert.equal(next - anchor, 25 * HOUR);
});

test("a cron in the spring gap fires at the shifted hour", () => {
  const now = local(2026, 3, 28, 12);
  const next = nextRun(parseCadence("30 2 * * *", now), now, now);
  assert.equal(new Date(next).toISOString(), "2026-03-29T01:30:00.000Z");
  assert.equal(formatLocal(next), "2026-03-29 03:30");
});

test("a cron in the repeated autumn hour counts only the first pass", () => {
  const now = local(2026, 10, 25, 0);
  const cadence = parseCadence("30 2 * * *", now);
  const first = nextRun(cadence, now, now);
  assert.equal(new Date(first).toISOString(), "2026-10-25T00:30:00.000Z");
  const following = nextRun(cadence, now, first);
  assert.equal(formatLocal(following), "2026-10-26 02:30");
});

test("a later time today is for today, a past or current one is for tomorrow", () => {
  const now = local(2026, 12, 16, 14);
  const later = parseCadence("15:00", now);
  assert.deepEqual(later, { kind: "once", text: "2026-12-16 15:00", at: local(2026, 12, 16, 15) });
  assert.equal(parseCadence("13:00", now).text, "2026-12-17 13:00");
  assert.equal(parseCadence("14:00", now).text, "2026-12-17 14:00");
  assert.equal(parseCadence("9:05", now).text, "2026-12-17 09:05");
});

test("a time beyond 24 hours and 59 minutes is rejected", () => {
  assert.throws(() => parseCadence("24:00", 0), /Invalid time/);
  assert.throws(() => parseCadence("12:60", 0), /Invalid time/);
});

test("a full date becomes a one-off cadence with canonical text", () => {
  const now = local(2026, 12, 16, 14);
  const cadence = parseCadence("2026-12-24 9:05", now);
  assert.deepEqual(cadence, { kind: "once", text: "2026-12-24 09:05", at: local(2026, 12, 24, 9, 5) });
  assert.equal(nextRun(cadence, 0, now), local(2026, 12, 24, 9, 5));
});

test("a nonexistent, past, timeless or DST-skipped date is rejected", () => {
  const now = local(2026, 12, 16, 14);
  assert.throws(() => parseCadence("2026-02-30 10:00", now), /Nonexistent/);
  assert.throws(() => parseCadence("2026-12-16 13:00", now), /already passed/);
  assert.throws(() => parseCadence("2026-12-16 14:00", now), /already passed/);
  assert.throws(() => parseCadence("2026-12-24", now), /Missing time/);
  assert.throws(() => parseCadence("2026-03-29 02:30", local(2026, 1, 1)), /Nonexistent/);
});

test("an impossible cron is rejected and a rare but possible one is not", () => {
  const now = local(2026, 12, 16);
  assert.throws(() => parseCadence("0 0 31 2 *", now), /never fires/);
  assert.throws(() => parseCadence("0 0 30 2 *", now), /never fires/);
  const leap = parseCadence("0 0 29 2 *", now);
  assert.equal(formatLocal(nextRun(leap, now, now)), "2028-02-29 00:00");
});

test("a cron with out-of-range values, reversed ranges or a zero step is rejected", () => {
  const now = local(2026, 12, 16);
  for (const text of ["60 * * * *", "* 24 * * *", "* * 0 * *", "* * 32 * *", "* * * 13 *", "* * * * 8", "5-1 * * * *", "*/0 * * * *", "1/5 * * * *", "a * * * *"]) {
    assert.throws(() => parseCadence(text, now), /Invalid cron|Invalid cadence/, text);
  }
});

test("a 6-field cron is rejected", () => {
  assert.throws(() => splitRequest("*/5 * * * * * do something"), /5 fields/);
  assert.throws(() => splitRequest("0 0 15 * * * do something"), /5 fields/);
});

test("a 5-field cron followed by a number in the prompt is not a 6-field one", () => {
  assert.deepEqual(splitRequest("0 15 * * * 3 times"), { cadence: "0 15 * * *", prompt: "3 times", autoDestroy: false, reuseTab: false });
});

test("day of month and day of week add up when both are restricted", () => {
  const now = local(2026, 1, 1);
  const either = parseCadence("0 0 13 * 5", now);
  assert.equal(formatLocal(nextRun(either, now, now)), "2026-01-02 00:00");
  assert.equal(formatLocal(nextRun(either, now, local(2026, 1, 2))), "2026-01-09 00:00");
  assert.equal(formatLocal(nextRun(either, now, local(2026, 1, 9))), "2026-01-13 00:00");
});

test("day of month and day of week intersect when either starts with *", () => {
  const now = local(2026, 1, 1);
  const both = parseCadence("0 0 */2 * 1", now);
  assert.equal(formatLocal(nextRun(both, now, now)), "2026-01-05 00:00");
  assert.equal(formatLocal(nextRun(parseCadence("0 0 13 * *", now), now, now)), "2026-01-13 00:00");
  assert.equal(formatLocal(nextRun(parseCadence("0 0 * * 5", now), now, now)), "2026-01-02 00:00");
});

test("7 means Sunday, even inside a range", () => {
  const now = local(2026, 1, 1);
  assert.equal(formatLocal(nextRun(parseCadence("0 0 * * 7", now), now, now)), "2026-01-04 00:00");
  const range = parseCadence("0 0 * * 6-7", now);
  assert.equal(formatLocal(nextRun(range, now, now)), "2026-01-03 00:00");
  assert.equal(formatLocal(nextRun(range, now, local(2026, 1, 3))), "2026-01-04 00:00");
});

test("cron lists, ranges and steps pick the nearest run", () => {
  const now = local(2026, 6, 10, 8, 20);
  assert.equal(formatLocal(nextRun(parseCadence("*/15 * * * *", now), now, now)), "2026-06-10 08:30");
  assert.equal(formatLocal(nextRun(parseCadence("0,30 9-17 * * *", now), now, now)), "2026-06-10 09:00");
  assert.equal(formatLocal(nextRun(parseCadence("10-40/10 8 * * *", now), now, now)), "2026-06-10 08:30");
  assert.equal(formatLocal(nextRun(parseCadence("0 0 1 1,7 *", now), now, now)), "2026-07-01 00:00");
  assert.equal(formatLocal(nextRun(parseCadence("0 0 1 1,7 *", now), now, local(2026, 7, 1))), "2027-01-01 00:00");
});

test("a cron is strictly after now", () => {
  const now = local(2026, 6, 10, 9, 0);
  assert.equal(formatLocal(nextRun(parseCadence("0 9 * * *", now), now, now)), "2026-06-11 09:00");
});

test("cron text is normalised", () => {
  assert.equal(parseCadence("0   15  * * *", 0).text, "0 15 * * *");
});

test("the flag counts right before the cadence", () => {
  assert.deepEqual(splitRequest("--auto-destroy 5m do x"), { cadence: "5m", prompt: "do x", autoDestroy: true, reuseTab: false });
});

test("the flag counts right after the cadence", () => {
  assert.deepEqual(splitRequest("5m --auto-destroy do x"), { cadence: "5m", prompt: "do x", autoDestroy: true, reuseTab: false });
  assert.deepEqual(splitRequest("0 15 * * * --reuse-tab do x"), { cadence: "0 15 * * *", prompt: "do x", autoDestroy: false, reuseTab: true });
  assert.deepEqual(splitRequest("2026-12-24 15:00 --auto-destroy do x").cadence, "2026-12-24 15:00");
});

test("a flag inside or at the end of the prompt is prompt text", () => {
  assert.deepEqual(splitRequest("5m do x --auto-destroy"), { cadence: "5m", prompt: "do x --auto-destroy", autoDestroy: false, reuseTab: false });
  assert.deepEqual(splitRequest("5m do --reuse-tab x"), { cadence: "5m", prompt: "do --reuse-tab x", autoDestroy: false, reuseTab: false });
});

test("a misspelled flag stays in the prompt", () => {
  const request = splitRequest("5m --auto-destroyed do x");
  assert.equal(request.autoDestroy, false);
  assert.equal(request.prompt, "--auto-destroyed do x");
});

test("a multiline prompt keeps newlines and inner spaces", () => {
  const prompt = "first line\n\n  second  line\n\tthird";
  assert.equal(splitRequest(`5m ${prompt}`).prompt, prompt);
  assert.equal(splitRequest(`0 15 * * * ${prompt}`).prompt, prompt);
  assert.equal(splitRequest(`5m\n${prompt}`).prompt, prompt);
});

test("a cron split over two lines is not a cron", () => {
  const request = splitRequest("0 15 *\n* * do x");
  assert.equal(request.cadence, "0");
  assert.throws(() => parseCadence(request.cadence, 0), /Invalid cadence/);
});

test("a request without cadence or prompt gives empty fields", () => {
  assert.deepEqual(splitRequest("5m"), { cadence: "5m", prompt: "", autoDestroy: false, reuseTab: false });
  assert.equal(splitRequest("").cadence, "");
});
