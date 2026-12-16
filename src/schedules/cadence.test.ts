process.env.TZ = "Europe/Rome";

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatLocal, nextRun, parseCadence, splitRequest } from "./cadence.js";

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const HOUR = 3_600_000;

test("m sono minuti e mo sono mesi", () => {
  assert.deepEqual(parseCadence("5m", 0), { kind: "interval", text: "5m", every: 5, unit: "m" });
  assert.deepEqual(parseCadence("2mo", 0), { kind: "interval", text: "2mo", every: 2, unit: "mo" });
  const anchor = local(2026, 1, 15, 10);
  assert.equal(nextRun(parseCadence("5m", anchor), anchor, anchor), anchor + 5 * 60_000);
  assert.equal(nextRun(parseCadence("2mo", anchor), anchor, anchor), local(2026, 3, 15, 10));
});

test("ogni unità di durata è riconosciuta", () => {
  for (const unit of ["s", "m", "h", "d", "w", "mo", "y"]) {
    assert.deepEqual(parseCadence(`3${unit}`, 0), { kind: "interval", text: `3${unit}`, every: 3, unit });
  }
});

test("durate non valide sono rifiutate", () => {
  for (const text of ["0s", "0mo", "5M", "5H", "-5m", "1.5h", "5x", "m", "", "5 m"]) {
    assert.throws(() => parseCadence(text, 0), /Cadenza non valida|maggiore di zero/, text);
  }
  assert.throws(() => parseCadence("99999999999y", 0), /troppo lunga/);
});

test("secondi, minuti e ore contano i millisecondi trascorsi dall'origine", () => {
  const anchor = local(2026, 5, 1, 8);
  assert.equal(nextRun(parseCadence("10s", anchor), anchor, anchor + 25_000), anchor + 30_000);
  assert.equal(nextRun(parseCadence("5m", anchor), anchor, anchor + 5 * 60_000), anchor + 10 * 60_000);
  assert.equal(nextRun(parseCadence("2h", anchor), anchor, anchor + HOUR), anchor + 2 * HOUR);
});

test("1mo dal 31 gennaio cade a fine febbraio e poi torna al 31 marzo", () => {
  const anchor = local(2026, 1, 31, 10);
  const cadence = parseCadence("1mo", anchor);
  const feb = nextRun(cadence, anchor, anchor);
  assert.equal(formatLocal(feb), "2026-02-28 10:00");
  const mar = nextRun(cadence, anchor, feb);
  assert.equal(formatLocal(mar), "2026-03-31 10:00");
  assert.equal(formatLocal(nextRun(cadence, anchor, mar)), "2026-04-30 10:00");
  assert.equal(formatLocal(nextRun(cadence, anchor, local(2026, 4, 30, 10))), "2026-05-31 10:00");
});

test("1y da un 29 febbraio cade il 28 e torna al 29 nell'anno bisestile", () => {
  const anchor = local(2024, 2, 29, 12);
  const cadence = parseCadence("1y", anchor);
  assert.equal(formatLocal(nextRun(cadence, anchor, anchor)), "2025-02-28 12:00");
  assert.equal(formatLocal(nextRun(cadence, anchor, local(2027, 6, 1))), "2028-02-29 12:00");
});

test("la prossima esecuzione è sempre strettamente dopo now, anche a molti periodi dall'origine", () => {
  const anchor = local(2020, 1, 1, 9);
  const cadence = parseCadence("1w", anchor);
  const now = local(2026, 12, 16, 9);
  const next = nextRun(cadence, anchor, now);
  assert.ok(next > now);
  assert.equal(formatLocal(next), "2026-12-23 09:00");
});

test("1d mantiene l'ora locale nel passaggio all'ora legale, 24h no", () => {
  const anchor = local(2026, 3, 28, 12);
  const daily = nextRun(parseCadence("1d", anchor), anchor, anchor);
  assert.equal(formatLocal(daily), "2026-03-29 12:00");
  assert.equal(daily - anchor, 23 * HOUR);
  const hours = nextRun(parseCadence("24h", anchor), anchor, anchor);
  assert.equal(formatLocal(hours), "2026-03-29 13:00");
});

test("1d mantiene l'ora locale nel ritorno all'ora solare", () => {
  const anchor = local(2026, 10, 24, 12);
  const next = nextRun(parseCadence("1d", anchor), anchor, anchor);
  assert.equal(formatLocal(next), "2026-10-25 12:00");
  assert.equal(next - anchor, 25 * HOUR);
});

test("un cron nel buco della primavera parte all'ora spostata", () => {
  const now = local(2026, 3, 28, 12);
  const next = nextRun(parseCadence("30 2 * * *", now), now, now);
  assert.equal(new Date(next).toISOString(), "2026-03-29T01:30:00.000Z");
  assert.equal(formatLocal(next), "2026-03-29 03:30");
});

test("un cron nell'ora ripetuta dell'autunno conta solo il primo passaggio", () => {
  const now = local(2026, 10, 25, 0);
  const cadence = parseCadence("30 2 * * *", now);
  const first = nextRun(cadence, now, now);
  assert.equal(new Date(first).toISOString(), "2026-10-25T00:30:00.000Z");
  const following = nextRun(cadence, now, first);
  assert.equal(formatLocal(following), "2026-10-26 02:30");
});

test("un orario futuro di oggi è per oggi, uno passato o uguale a ora è per domani", () => {
  const now = local(2026, 12, 16, 14);
  const later = parseCadence("15:00", now);
  assert.deepEqual(later, { kind: "once", text: "2026-12-16 15:00", at: local(2026, 12, 16, 15) });
  assert.equal(parseCadence("13:00", now).text, "2026-12-17 13:00");
  assert.equal(parseCadence("14:00", now).text, "2026-12-17 14:00");
  assert.equal(parseCadence("9:05", now).text, "2026-12-17 09:05");
});

test("un orario fuori da 24 ore e 59 minuti è rifiutato", () => {
  assert.throws(() => parseCadence("24:00", 0), /Orario non valido/);
  assert.throws(() => parseCadence("12:60", 0), /Orario non valido/);
});

test("una data completa diventa una cadenza una tantum con testo canonico", () => {
  const now = local(2026, 12, 16, 14);
  const cadence = parseCadence("2026-12-24 9:05", now);
  assert.deepEqual(cadence, { kind: "once", text: "2026-12-24 09:05", at: local(2026, 12, 24, 9, 5) });
  assert.equal(nextRun(cadence, 0, now), local(2026, 12, 24, 9, 5));
});

test("una data inesistente, passata, senza orario o saltata dall'ora legale è rifiutata", () => {
  const now = local(2026, 12, 16, 14);
  assert.throws(() => parseCadence("2026-02-30 10:00", now), /inesistente/);
  assert.throws(() => parseCadence("2026-12-16 13:00", now), /già passata/);
  assert.throws(() => parseCadence("2026-12-16 14:00", now), /già passata/);
  assert.throws(() => parseCadence("2026-12-24", now), /Manca l'orario/);
  assert.throws(() => parseCadence("2026-03-29 02:30", local(2026, 1, 1)), /inesistente/);
});

test("un cron impossibile è rifiutato e uno raro ma possibile no", () => {
  const now = local(2026, 12, 16);
  assert.throws(() => parseCadence("0 0 31 2 *", now), /non scatta mai/);
  assert.throws(() => parseCadence("0 0 30 2 *", now), /non scatta mai/);
  const leap = parseCadence("0 0 29 2 *", now);
  assert.equal(formatLocal(nextRun(leap, now, now)), "2028-02-29 00:00");
});

test("un cron con valori fuori scala, intervalli rovesciati o passo zero è rifiutato", () => {
  const now = local(2026, 12, 16);
  for (const text of ["60 * * * *", "* 24 * * *", "* * 0 * *", "* * 32 * *", "* * * 13 *", "* * * * 8", "5-1 * * * *", "*/0 * * * *", "1/5 * * * *", "a * * * *"]) {
    assert.throws(() => parseCadence(text, now), /Cron non valido|Cadenza non valida/, text);
  }
});

test("un cron a 6 campi è rifiutato", () => {
  assert.throws(() => splitRequest("*/5 * * * * * fai qualcosa"), /5 campi/);
  assert.throws(() => splitRequest("0 0 15 * * * fai qualcosa"), /5 campi/);
});

test("un cron a 5 campi seguito da un numero nel prompt non è un 6 campi", () => {
  assert.deepEqual(splitRequest("0 15 * * * 3 volte"), { cadence: "0 15 * * *", prompt: "3 volte", autoDestroy: false, reuseTab: false });
});

test("giorno del mese e della settimana si sommano quando sono entrambi ristretti", () => {
  const now = local(2026, 1, 1);
  const either = parseCadence("0 0 13 * 5", now);
  assert.equal(formatLocal(nextRun(either, now, now)), "2026-01-02 00:00");
  assert.equal(formatLocal(nextRun(either, now, local(2026, 1, 2))), "2026-01-09 00:00");
  assert.equal(formatLocal(nextRun(either, now, local(2026, 1, 9))), "2026-01-13 00:00");
});

test("giorno del mese e della settimana si intersecano quando uno dei due comincia con *", () => {
  const now = local(2026, 1, 1);
  const both = parseCadence("0 0 */2 * 1", now);
  assert.equal(formatLocal(nextRun(both, now, now)), "2026-01-05 00:00");
  assert.equal(formatLocal(nextRun(parseCadence("0 0 13 * *", now), now, now)), "2026-01-13 00:00");
  assert.equal(formatLocal(nextRun(parseCadence("0 0 * * 5", now), now, now)), "2026-01-02 00:00");
});

test("7 vale domenica, anche dentro un intervallo", () => {
  const now = local(2026, 1, 1);
  assert.equal(formatLocal(nextRun(parseCadence("0 0 * * 7", now), now, now)), "2026-01-04 00:00");
  const range = parseCadence("0 0 * * 6-7", now);
  assert.equal(formatLocal(nextRun(range, now, now)), "2026-01-03 00:00");
  assert.equal(formatLocal(nextRun(range, now, local(2026, 1, 3))), "2026-01-04 00:00");
});

test("liste, intervalli e passi del cron scelgono l'esecuzione più vicina", () => {
  const now = local(2026, 6, 10, 8, 20);
  assert.equal(formatLocal(nextRun(parseCadence("*/15 * * * *", now), now, now)), "2026-06-10 08:30");
  assert.equal(formatLocal(nextRun(parseCadence("0,30 9-17 * * *", now), now, now)), "2026-06-10 09:00");
  assert.equal(formatLocal(nextRun(parseCadence("10-40/10 8 * * *", now), now, now)), "2026-06-10 08:30");
  assert.equal(formatLocal(nextRun(parseCadence("0 0 1 1,7 *", now), now, now)), "2026-07-01 00:00");
  assert.equal(formatLocal(nextRun(parseCadence("0 0 1 1,7 *", now), now, local(2026, 7, 1))), "2027-01-01 00:00");
});

test("un cron è strettamente dopo now", () => {
  const now = local(2026, 6, 10, 9, 0);
  assert.equal(formatLocal(nextRun(parseCadence("0 9 * * *", now), now, now)), "2026-06-11 09:00");
});

test("il testo di un cron è normalizzato", () => {
  assert.equal(parseCadence("0   15  * * *", 0).text, "0 15 * * *");
});

test("l'opzione conta se sta subito prima della cadenza", () => {
  assert.deepEqual(splitRequest("--auto-destroy 5m fai x"), { cadence: "5m", prompt: "fai x", autoDestroy: true, reuseTab: false });
});

test("l'opzione conta se sta subito dopo la cadenza", () => {
  assert.deepEqual(splitRequest("5m --auto-destroy fai x"), { cadence: "5m", prompt: "fai x", autoDestroy: true, reuseTab: false });
  assert.deepEqual(splitRequest("0 15 * * * --reuse-tab fai x"), { cadence: "0 15 * * *", prompt: "fai x", autoDestroy: false, reuseTab: true });
  assert.deepEqual(splitRequest("2026-12-24 15:00 --auto-destroy fai x").cadence, "2026-12-24 15:00");
});

test("l'opzione nel prompt o in coda è testo del prompt", () => {
  assert.deepEqual(splitRequest("5m fai x --auto-destroy"), { cadence: "5m", prompt: "fai x --auto-destroy", autoDestroy: false, reuseTab: false });
  assert.deepEqual(splitRequest("5m fai --reuse-tab x"), { cadence: "5m", prompt: "fai --reuse-tab x", autoDestroy: false, reuseTab: false });
});

test("un'opzione scritta male resta nel prompt", () => {
  const request = splitRequest("5m --auto-destroyed fai x");
  assert.equal(request.autoDestroy, false);
  assert.equal(request.prompt, "--auto-destroyed fai x");
});

test("il prompt su più righe conserva a capo e spazi interni", () => {
  const prompt = "prima riga\n\n  seconda  riga\n\tterza";
  assert.equal(splitRequest(`5m ${prompt}`).prompt, prompt);
  assert.equal(splitRequest(`0 15 * * * ${prompt}`).prompt, prompt);
  assert.equal(splitRequest(`5m\n${prompt}`).prompt, prompt);
});

test("un cron spezzato su due righe non è un cron", () => {
  const request = splitRequest("0 15 *\n* * fai x");
  assert.equal(request.cadence, "0");
  assert.throws(() => parseCadence(request.cadence, 0), /Cadenza non valida/);
});

test("una richiesta senza cadenza o senza prompt dà campi vuoti", () => {
  assert.deepEqual(splitRequest("5m"), { cadence: "5m", prompt: "", autoDestroy: false, reuseTab: false });
  assert.equal(splitRequest("").cadence, "");
});
