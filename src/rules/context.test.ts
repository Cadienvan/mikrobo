import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Conversation, runIn } from "../conversation.js";
import type { SubAgentInfo } from "../agents/registry.js";
import { resetSession } from "../lifecycle.js";
import { MAIN_AGENT_ID } from "../agents/constants.js";

// Il workspace si fissa all'import di paths.ts: si cambia cartella prima di caricare il modulo.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-ctx-")));
fs.mkdirSync(path.join(ws, "src"), { recursive: true });
fs.writeFileSync(path.join(ws, "MIKROBO.md"), "REGOLA-PROGETTO");
fs.writeFileSync(path.join(ws, "src", "MIKROBO.md"), "REGOLA-SRC");
fs.mkdirSync(path.join(ws, ".mikrobo", "skills", "demo"), { recursive: true });
fs.writeFileSync(path.join(ws, ".mikrobo", "skills", "demo", "SKILL.md"), "---\ndescription: DESCRIZIONE-SKILL\n---\ncorpo");
process.chdir(ws);
const { systemPromptFor, withRules } = await import("./context.js");
const target = path.join(ws, "src", "x.ts");

test("systemPromptFor: prompt di base e regole del progetto, riletti a ogni chiamata", () => {
  assert.ok(systemPromptFor("BASE").startsWith("BASE"));
  assert.ok(systemPromptFor("BASE").includes("REGOLA-PROGETTO"));
  fs.writeFileSync(path.join(ws, "MIKROBO.md"), "REGOLA-NUOVA");
  const next = systemPromptFor("BASE");
  assert.ok(next.includes("REGOLA-NUOVA") && !next.includes("REGOLA-PROGETTO"));
  fs.writeFileSync(path.join(ws, "MIKROBO.md"), "REGOLA-PROGETTO");
});

test("systemPromptFor: l'elenco delle skill sta nel prompt, senza il corpo", () => {
  const prompt = systemPromptFor("BASE");
  assert.ok(prompt.includes("# Skill disponibili") && prompt.includes("- demo: DESCRIZIONE-SKILL"));
  assert.ok(!prompt.includes("corpo"));
});

test("withRules: main le vede una volta, un sub-agent le vede a sua volta, poi non più", () => {
  const conversation = new Conversation("s1");
  runIn(conversation, () => {
    // Senza registerSubAgent: emit scriverebbe nel file di sessione vero, in data/.
    const sub = { id: "agent-test", rulesSeen: new Set<string>() } as unknown as SubAgentInfo;
    conversation.agents.set(sub.id, sub);
    assert.ok(withRules(MAIN_AGENT_ID, target, "T").includes("REGOLA-SRC"));
    assert.equal(withRules(MAIN_AGENT_ID, target, "T"), "T");
    assert.ok(withRules(sub.id, target, "T").includes("REGOLA-SRC"), "contesto separato");
    assert.equal(withRules(sub.id, target, "T"), "T");
  });
});

test("withRules: fuori da una conversazione restituisce il testo senza fallire", () => {
  assert.equal(withRules(MAIN_AGENT_ID, target, "T"), "T");
});

test("withRules: un agente sconosciuto non riceve nulla e non rompe nulla", () => {
  runIn(new Conversation("s2"), () => assert.equal(withRules("agent-inesistente", target, "T"), "T"));
});

test("una nuova sessione nella stessa tab rimostra le regole", () => {
  const conversation = new Conversation("s3");
  runIn(conversation, () => {
    assert.notEqual(withRules(MAIN_AGENT_ID, target, "T"), "T");
    assert.equal(withRules(MAIN_AGENT_ID, target, "T"), "T");
  });
  resetSession(conversation, "s3b", []);
  runIn(conversation, () => assert.notEqual(withRules(MAIN_AGENT_ID, target, "T"), "T"));
});
