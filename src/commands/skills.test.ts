import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Conversation } from "../conversation.js";

// Il workspace si fissa all'import di paths.ts: si cambia cartella prima di caricare il comando e il tool.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-cmd-skills-")));
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(ws, rel)), { recursive: true });
  fs.writeFileSync(path.join(ws, rel), text);
};
process.chdir(ws);
const { runCommand } = await import("./index.js");
const tools = (await import("../tools/index.js")).default;
const ctx = { conversation: {} as Conversation };

test("/skills: senza skill spiega dove crearle", async () => {
  assert.match((await runCommand("/skills", ctx))!, /Nessuna skill/);
});

test("/skills: elenca le valide e segnala i problemi", async () => {
  put(".mikrobo/skills/demo/SKILL.md", "---\ndescription: fa una demo\n---\ncorpo");
  put(".mikrobo/skills/rotta/SKILL.md", "---\nname: rotta\n---\ncorpo");
  const out = (await runCommand("/skills", ctx))!;
  assert.match(out, /`demo` · progetto · fa una demo/);
  assert.match(out, /Problemi:\n- progetto\/rotta: manca la description/);
});

test("/help documenta /skills", async () => {
  assert.match((await runCommand("/help", ctx))!, /`\/skills`/);
});

test("skill_load è nel registro dei tool, per main e per i sub-agent", async () => {
  assert.ok(tools.skill_load);
  const { AGENT_TOOLS_FOR_MAIN } = await import("../tools/agents/main-only.js");
  assert.ok(!AGENT_TOOLS_FOR_MAIN.includes("skill_load"));
});

test("skill_load: corpo, cartella e file di supporto; errore per una sconosciuta", async () => {
  put(".mikrobo/skills/demo/extra.md", "x");
  const signal = new AbortController().signal;
  const out = await tools.skill_load.exec({ name: "demo" }, { agentId: "main", signal });
  assert.ok(out.startsWith("[skill: demo · progetto]\nCartella: " + path.join(ws, ".mikrobo/skills/demo")));
  assert.ok(out.includes("File di supporto (leggili con read_file se servono): extra.md"));
  assert.ok(out.endsWith("\n\ncorpo"));
  await assert.rejects(tools.skill_load.exec({ name: "boh" }, { agentId: "main", signal }), /Skill sconosciuta: "boh"\. Disponibili: demo/);
});
