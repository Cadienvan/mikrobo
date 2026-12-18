import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { DATA_DIR } from "../user-dir.js";
import { MAIN_AGENT_ID } from "./constants.js";
import { listSessions, newSession, readSession, sessionFile } from "./sessions.js";

const say = (id: string, text: string) =>
  fs.appendFileSync(sessionFile(id), JSON.stringify({ ts: new Date().toISOString(), agent: MAIN_AGENT_ID, kind: "user", text }) + "\n");

test("sessions are listed and resumed only in the folder they were opened in", () => {
  const here = newSession("/work/here");
  const there = newSession("/work/there");
  say(here, "hello from here");
  say(there, "hello from there");

  assert.deepEqual(listSessions("/work/here").map((s) => s.id), [here]);
  assert.deepEqual(listSessions("/work/there").map((s) => s.id), [there]);
  assert.equal(typeof readSession(here, "/work/here"), "object");
  assert.equal(readSession(there, "/work/here"), `Session not found: ${there}`);
});

test("a session saved without its folder belongs to none", () => {
  fs.mkdirSync(path.join(DATA_DIR, "sessions"), { recursive: true });
  const old = "0ld5e551";
  fs.writeFileSync(sessionFile(old), "");
  say(old, "from before");

  assert.ok(!listSessions("/work/here").some((s) => s.id === old));
  assert.equal(readSession(old, "/work/here"), `Session not found: ${old}`);
});
