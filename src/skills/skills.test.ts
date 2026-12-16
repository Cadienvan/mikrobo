import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  MAX_BODY_CHARS,
  MAX_DESCRIPTION_CHARS,
  MAX_SKILLS,
  MAX_SUPPORT_FILES,
  TRUNCATED_MARK,
  installSkillsDir,
  listSkills,
  loadSkill,
  parseFrontmatter,
  projectSkillsDir,
  skillsPromptSection,
} from "./skills.js";

const tempDir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mikrobo-skills-")));
const put = (file: string, text: string): string => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const skill = (dir: string, folder: string, front: string, body = "Istruzioni.") =>
  put(path.join(dir, folder, "SKILL.md"), `---\n${front}\n---\n${body}`);

test("parseFrontmatter: chiavi, virgolette, CRLF e BOM", () => {
  const { meta, body } = parseFrontmatter('\uFEFF---\r\nname: demo\r\ndescription: "Fa una cosa: bene"\r\n---\r\nCorpo\r\nsu due righe');
  assert.deepEqual(meta, { name: "demo", description: "Fa una cosa: bene" });
  assert.equal(body, "Corpo\nsu due righe");
});

test("parseFrontmatter: valori su più righe, anche con > e |", () => {
  const folded = parseFrontmatter("---\nname: a\ndescription: >\n  prima riga\n  seconda riga\nother: x\n---\ncorpo");
  assert.equal(folded.meta.description, "prima riga seconda riga");
  assert.equal(folded.meta.other, "x");
  assert.equal(parseFrontmatter("---\ndescription: uno\n  due\n---\n").meta.description, "uno due");
});

test("parseFrontmatter: senza frontmatter, o non chiuso, il testo resta tutto corpo", () => {
  assert.deepEqual(parseFrontmatter("solo testo"), { meta: {}, body: "solo testo" });
  assert.deepEqual(parseFrontmatter("---\nname: a\nnon chiuso"), { meta: {}, body: "---\nname: a\nnon chiuso" });
  assert.equal(parseFrontmatter("---\nname: a\n---").body, "");
});

test("listSkills: cartelle assenti o vuote non sono un errore", () => {
  assert.deepEqual(listSkills(tempDir(), tempDir()), { skills: [], problems: [] });
});

test("listSkills: nome di default dalla cartella, ordinate, con la fonte", () => {
  const install = tempDir();
  const ws = tempDir();
  skill(installSkillsDir(install), "zeta", "description: ultima");
  skill(projectSkillsDir(ws), "alfa", "name: alfa-uno\ndescription: prima");
  const { skills, problems } = listSkills(install, ws);
  assert.deepEqual(skills.map((s) => [s.name, s.source, s.description]), [
    ["alfa-uno", "progetto", "prima"],
    ["zeta", "installazione", "ultima"],
  ]);
  assert.deepEqual(problems, []);
});

test("listSkills: a parità di nome vince il progetto", () => {
  const install = tempDir();
  const ws = tempDir();
  skill(installSkillsDir(install), "demo", "description: dall'installazione");
  skill(projectSkillsDir(ws), "demo", "description: dal progetto");
  const { skills } = listSkills(install, ws);
  assert.equal(skills.length, 1);
  assert.deepEqual([skills[0].source, skills[0].description], ["progetto", "dal progetto"]);
});

test("listSkills: nome non valido, description mancante o duplicato sono segnalati, non fatali", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  skill(dir, "ok", "description: va bene");
  skill(dir, "Maiuscola", "description: nome sbagliato");
  skill(dir, "senza-desc", "name: senza-desc");
  skill(dir, "vuota", "description:   ");
  skill(dir, "altra", "name: ok\ndescription: stesso nome");
  const { skills, problems } = listSkills(tempDir(), ws);
  assert.deepEqual(skills.map((s) => s.name), ["ok"]);
  assert.equal(problems.length, 4);
  assert.ok(problems.some((p) => p.includes("Maiuscola") && p.includes("nome non valido")));
  assert.ok(problems.some((p) => p.includes("senza-desc") && p.includes("description")));
  assert.ok(problems.some((p) => p.includes("vuota")));
  assert.ok(problems.some((p) => p.includes("duplicato")));
});

test("listSkills: cartelle senza SKILL.md, file sciolti, symlink e SKILL.md-symlink non contano", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  fs.mkdirSync(path.join(dir, "vuota"), { recursive: true });
  put(path.join(dir, "file.md"), "x");
  const outside = tempDir();
  skill(outside, "esterna", "description: fuori");
  fs.symlinkSync(path.join(outside, "esterna"), path.join(dir, "link-cartella"));
  fs.mkdirSync(path.join(dir, "link-file"));
  fs.symlinkSync(path.join(outside, "esterna", "SKILL.md"), path.join(dir, "link-file", "SKILL.md"));
  assert.deepEqual(listSkills(tempDir(), ws), { skills: [], problems: [] });
});

test("listSkills: una skill nuova vale subito, senza riavvio", () => {
  const ws = tempDir();
  assert.equal(listSkills(tempDir(), ws).skills.length, 0);
  skill(projectSkillsDir(ws), "nuova", "description: appena creata");
  assert.equal(listSkills(tempDir(), ws).skills.length, 1);
});

test("listSkills: oltre il tetto restano tutte caricabili ma nel prompt solo le prime", () => {
  const ws = tempDir();
  for (let i = 0; i < MAX_SKILLS + 3; i++) skill(projectSkillsDir(ws), `s${String(i).padStart(3, "0")}`, "description: d");
  const { skills, problems } = listSkills(tempDir(), ws);
  assert.equal(skills.length, MAX_SKILLS + 3);
  assert.equal(problems.length, 1);
  const section = skillsPromptSection(skills);
  assert.equal(section.split("\n").filter((l) => l.startsWith("- ")).length, MAX_SKILLS);
  assert.doesNotThrow(() => loadSkill(tempDir(), ws, `s${String(MAX_SKILLS + 2).padStart(3, "0")}`));
});

test("skillsPromptSection: vuota senza skill; con skill nome, descrizione su una riga, tagliata", () => {
  assert.equal(skillsPromptSection([]), "");
  const long = "x".repeat(MAX_DESCRIPTION_CHARS + 50);
  const section = skillsPromptSection([
    { name: "a", description: "una\nsu  più righe", source: "progetto", dir: "/d", file: "/d/SKILL.md" },
    { name: "b", description: long, source: "progetto", dir: "/d", file: "/d/SKILL.md" },
  ]);
  assert.ok(section.startsWith("# Skill disponibili") && section.includes("skill_load"));
  assert.ok(section.includes("- a: una su più righe"));
  assert.ok(section.includes(`- b: ${"x".repeat(MAX_DESCRIPTION_CHARS)}…`) && !section.includes("x".repeat(MAX_DESCRIPTION_CHARS + 1)));
});

test("loadSkill: corpo senza frontmatter, cartella e file di supporto (non SKILL.md)", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  skill(dir, "demo", "description: d", "Passo 1\nPasso 2");
  put(path.join(dir, "demo", "extra.md"), "x");
  put(path.join(dir, "demo", "scripts", "run.sh"), "x");
  const loaded = loadSkill(tempDir(), ws, "demo");
  assert.equal(loaded.body, "Passo 1\nPasso 2");
  assert.equal(loaded.skill.dir, path.join(dir, "demo"));
  assert.deepEqual(loaded.support, ["extra.md", "scripts/run.sh"]);
});

test("loadSkill: skill sconosciuta elenca le disponibili; senza skill lo dice", () => {
  const ws = tempDir();
  assert.throws(() => loadSkill(tempDir(), ws, "x"), /Non ci sono skill disponibili/);
  skill(projectSkillsDir(ws), "uno", "description: d");
  skill(projectSkillsDir(ws), "due", "description: d");
  assert.throws(() => loadSkill(tempDir(), ws, "tre"), /Skill sconosciuta: "tre"\. Disponibili: due, uno/);
  assert.doesNotThrow(() => loadSkill(tempDir(), ws, "  uno  "), "spazi attorno al nome ignorati");
});

test("loadSkill: corpo lungo troncato, corpo vuoto segnalato", () => {
  const ws = tempDir();
  skill(projectSkillsDir(ws), "lunga", "description: d", "a".repeat(MAX_BODY_CHARS + 100));
  assert.equal(loadSkill(tempDir(), ws, "lunga").body, "a".repeat(MAX_BODY_CHARS) + `\n${TRUNCATED_MARK}`);
  skill(projectSkillsDir(ws), "vuota", "description: d", "");
  assert.equal(loadSkill(tempDir(), ws, "vuota").body, "(la skill non ha istruzioni)");
});

test("loadSkill: i file di supporto sono limitati e i symlink esclusi", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  skill(dir, "grande", "description: d");
  for (let i = 0; i < MAX_SUPPORT_FILES + 10; i++) put(path.join(dir, "grande", `f${String(i).padStart(3, "0")}.txt`), "x");
  fs.symlinkSync("/etc/hostname", path.join(dir, "grande", "link.txt"));
  const { support } = loadSkill(tempDir(), ws, "grande");
  assert.equal(support.length, MAX_SUPPORT_FILES);
  assert.ok(!support.includes("link.txt"));
});

test("loadSkill: i file di supporto si cercano solo fino a tre livelli", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  skill(dir, "fondo", "description: d");
  put(path.join(dir, "fondo", "a", "b", "tre.txt"), "x");
  put(path.join(dir, "fondo", "a", "b", "c", "quattro.txt"), "x");
  assert.deepEqual(loadSkill(tempDir(), ws, "fondo").support, ["a/b/tre.txt"]);
});
