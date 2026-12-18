import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { DATA_DIR } from "../user-dir.js";
import { MAIN_AGENT_ID } from "./constants.js";
import { archiveSession, deleteSession, listSessions, newSession, readSession, sessionFile } from "./sessions.js";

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

test("an archived session leaves the list but can still be opened; a deleted one is gone", () => {
  const kept = newSession("/work/arch");
  const gone = newSession("/work/arch");
  say(kept, "keep me");
  say(gone, "delete me");

  assert.equal(archiveSession(kept, "/work/arch"), true);
  assert.deepEqual(listSessions("/work/arch").map((s) => s.id), [gone]);
  assert.equal(typeof readSession(kept, "/work/arch"), "object");

  assert.equal(deleteSession(gone, "/work/arch"), true);
  assert.deepEqual(listSessions("/work/arch"), []);
  assert.ok(!fs.existsSync(sessionFile(gone)));
  assert.equal(readSession(gone, "/work/arch"), `Session not found: ${gone}`);
});

test("archive and delete touch only the workspace's own sessions, by exact id", () => {
  const other = newSession("/work/elsewhere");
  say(other, "not yours");
  assert.equal(deleteSession(other, "/work/arch"), false);
  assert.equal(archiveSession(other.slice(0, 3), "/work/elsewhere"), false);
  assert.ok(fs.existsSync(sessionFile(other)));
  assert.equal(listSessions("/work/elsewhere").length, 1);
});
