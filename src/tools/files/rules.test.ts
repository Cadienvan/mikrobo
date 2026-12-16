import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { SubAgentInfo } from "../../agents/registry.js";
import { Conversation, runIn } from "../../conversation.js";
import { CONFLICT_NOTE, RULES_TOOL_NOTE } from "../../rules/rules.js";

// Il workspace si fissa all'import di paths.ts: si cambia cartella prima di caricare i tool.
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-tools-")));
const put = (rel: string, text: string): string => {
  const file = path.join(ws, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
put("MIKROBO.md", "REGOLA-PROGETTO");
put("src/MIKROBO.md", "REGOLA-SRC");
put("src/a.ts", "const a = 1;\nconst needle = 2;\n");
put("lib/b.ts", "const b = 1;\n");
process.chdir(ws);

const files = (await import("./index.js")).default;
const AGENT = { id: "agent-t", rulesSeen: new Set<string>() } as unknown as SubAgentInfo;
const call = (conversation: Conversation, tool: string, args: Record<string, unknown>, agentId = "main") =>
  runIn(conversation, () => files[tool].exec(args, { agentId, signal: new AbortController().signal }));
const fresh = () => {
  const conversation = new Conversation("s-tools");
  conversation.agents.set(AGENT.id, { id: AGENT.id, rulesSeen: new Set<string>() } as unknown as SubAgentInfo);
  return conversation;
};
const BLOCK = "[regole: src/MIKROBO.md]\nREGOLA-SRC";

test("read_file: le regole vengono prima del contenuto, una volta sola; il progetto non si ripete", async () => {
  const c = fresh();
  const first = await call(c, "read_file", { path: "src/a.ts" });
  assert.ok(first.includes(BLOCK));
  assert.ok(first.indexOf("REGOLA-SRC") < first.indexOf("const a = 1;"), "prima del contenuto");
  assert.ok(!first.includes("REGOLA-PROGETTO"), "il livello progetto sta già nel prompt");
  assert.equal(await call(c, "read_file", { path: "src/a.ts" }), "const a = 1;\nconst needle = 2;\n");
});

test("read_file: un altro agente ha il suo contesto e rivede le regole", async () => {
  const c = fresh();
  await call(c, "read_file", { path: "src/a.ts" });
  assert.ok((await call(c, "read_file", { path: "src/a.ts" }, AGENT.id)).includes(BLOCK));
});

test("read_file: file senza regole, o fuori dal workspace, resta com'è", async () => {
  const c = fresh();
  assert.equal(await call(c, "read_file", { path: "lib/b.ts" }), "const b = 1;\n");
  const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-out-")), "x.txt");
  fs.mkdirSync(path.dirname(outside), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(outside), "MIKROBO.md"), "FUORI");
  fs.writeFileSync(outside, "ciao");
  assert.equal(await call(c, "read_file", { path: outside }), "ciao");
});

test("read_file: una lettura che fallisce non consuma le regole", async () => {
  const c = fresh();
  await assert.rejects(call(c, "read_file", { path: "src/non-esiste.ts" }));
  assert.ok((await call(c, "read_file", { path: "src/a.ts" })).includes(BLOCK));
});

test("read_file: le regole restano in testa e il rimando a offset in fondo anche con un file lungo", async () => {
  put("src/lungo.txt", Array.from({ length: 800 }, (_, i) => `riga ${i + 1}`).join("\n"));
  const out = await call(fresh(), "read_file", { path: "src/lungo.txt" });
  assert.ok(out.startsWith(CONFLICT_NOTE) && out.includes(BLOCK));
  assert.ok(out.endsWith("[righe 1-500 di 800: usa offset=501 per continuare]"));
});

test("read_file: un file enorme non taglia le regole", async () => {
  put("src/enorme.txt", "x".repeat(100_000));
  const out = await call(fresh(), "read_file", { path: "src/enorme.txt", limit: 1 });
  assert.ok(out.startsWith(CONFLICT_NOTE) && out.includes(BLOCK));
});

test("edit_file e write_file: creare o modificare un file mostra le regole della sua cartella", async () => {
  const c = fresh();
  const created = await call(c, "write_file", { path: "src/nuovo/n.ts", content: "x" });
  assert.ok(created.includes(BLOCK) && created.endsWith('File "src/nuovo/n.ts" creato'));
  assert.equal(fs.readFileSync(path.join(ws, "src/nuovo/n.ts"), "utf-8"), "x", "il file contiene solo il suo contenuto");

  const c2 = fresh();
  const edited = await call(c2, "edit_file", { path: "src/a.ts", old_text: "needle = 2", new_text: "needle = 3" });
  assert.ok(edited.includes(BLOCK) && edited.endsWith('File "src/a.ts" modificato'));
  assert.equal(fs.readFileSync(path.join(ws, "src/a.ts"), "utf-8"), "const a = 1;\nconst needle = 3;\n");

  const c3 = fresh();
  const made = await call(c3, "edit_file", { path: "src/e/e.ts", old_text: "", new_text: "y" });
  assert.ok(made.includes(BLOCK) && made.endsWith('creato'));
  fs.writeFileSync(path.join(ws, "src/a.ts"), "const a = 1;\nconst needle = 2;\n");
});

test("edit_file: un errore non mostra né consuma le regole", async () => {
  const c = fresh();
  await assert.rejects(call(c, "edit_file", { path: "src/a.ts", old_text: "assente", new_text: "x" }));
  assert.ok((await call(c, "read_file", { path: "src/a.ts" })).includes(BLOCK));
});

test("list_files e search_files: valgono come lettura della cartella", async () => {
  const listed = await call(fresh(), "list_files", { path: "src" });
  assert.ok(listed.startsWith(CONFLICT_NOTE) && listed.includes(BLOCK) && listed.includes("a.ts"));

  const found = await call(fresh(), "search_files", { pattern: "needle", path: "src" });
  assert.ok(found.startsWith(CONFLICT_NOTE) && found.includes(BLOCK) && found.includes("src/a.ts:2:const needle"));

  const none = await call(fresh(), "search_files", { pattern: "inesistente-xyz", path: "src" });
  assert.ok(none.includes(BLOCK) && none.endsWith("Nessun risultato"));

  fs.mkdirSync(path.join(ws, "src", "vuota"), { recursive: true });
  const empty = await call(fresh(), "list_files", { path: "src/vuota" });
  assert.ok(empty.includes(BLOCK) && empty.endsWith("Cartella vuota"));
});

test("list_files e search_files dalla radice del progetto non aggiungono regole", async () => {
  assert.ok(!(await call(fresh(), "list_files", {})).includes("[regole:"));
  assert.ok(!(await call(fresh(), "search_files", { pattern: "needle" })).includes("[regole:"));
});

test("delete_file non porta regole e non le consuma", async () => {
  put("src/da-togliere.ts", "x");
  const c = fresh();
  assert.ok(!(await call(c, "delete_file", { path: "src/da-togliere.ts" })).includes("[regole:"));
  assert.ok((await call(c, "read_file", { path: "src/a.ts" })).includes(BLOCK));
});

test("le descrizioni dei tool su file dichiarano il comportamento", () => {
  for (const name of ["read_file", "write_file", "edit_file", "list_files", "search_files"]) {
    assert.ok(files[name].function.description?.includes(RULES_TOOL_NOTE), name);
  }
});
