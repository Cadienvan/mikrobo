import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  MAX_BODY_CHARS,
  createSkill,
  deleteSkill,
  findSkill,
  planSkillUpdate,
  writeSkillUpdate,
  MAX_DESCRIPTION_CHARS,
  MAX_SKILLS,
  MAX_SUPPORT_FILES,
  MAX_SUPPORT_FILE_CHARS,
  TRUNCATED_MARK,
  userSkillsDir,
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
const skill = (dir: string, folder: string, front: string, body = "Instructions.") =>
  put(path.join(dir, folder, "SKILL.md"), `---\n${front}\n---\n${body}`);

test("parseFrontmatter: keys, quotes, CRLF and BOM", () => {
  const { meta, body } = parseFrontmatter('\uFEFF---\r\nname: demo\r\ndescription: "Does one thing: well"\r\n---\r\nBody\r\non two lines');
  assert.deepEqual(meta, { name: "demo", description: "Does one thing: well" });
  assert.equal(body, "Body\non two lines");
});

test("parseFrontmatter: multi-line values, also with > and |", () => {
  const folded = parseFrontmatter("---\nname: a\ndescription: >\n  first line\n  second line\nother: x\n---\nbody");
  assert.equal(folded.meta.description, "first line second line");
  assert.equal(folded.meta.other, "x");
  assert.equal(parseFrontmatter("---\ndescription: one\n  two\n---\n").meta.description, "one two");
});

test("parseFrontmatter: without frontmatter, or unclosed, the whole text stays body", () => {
  assert.deepEqual(parseFrontmatter("just text"), { meta: {}, body: "just text" });
  assert.deepEqual(parseFrontmatter("---\nname: a\nunclosed"), { meta: {}, body: "---\nname: a\nunclosed" });
  assert.equal(parseFrontmatter("---\nname: a\n---").body, "");
});

test("listSkills: missing or empty folders are not an error", () => {
  assert.deepEqual(listSkills(tempDir(), tempDir()), { skills: [], problems: [] });
});

test("listSkills: default name from the folder, sorted, with the source", () => {
  const user = tempDir();
  const ws = tempDir();
  skill(userSkillsDir(user), "zeta", "description: last");
  skill(projectSkillsDir(ws), "alpha", "name: alpha-one\ndescription: first");
  const { skills, problems } = listSkills(user, ws);
  assert.deepEqual(skills.map((s) => [s.name, s.source, s.description]), [
    ["alpha-one", "project", "first"],
    ["zeta", "user", "last"],
  ]);
  assert.deepEqual(problems, []);
});

test("listSkills: on a name clash the project wins", () => {
  const user = tempDir();
  const ws = tempDir();
  skill(userSkillsDir(user), "demo", "description: from user");
  skill(projectSkillsDir(ws), "demo", "description: from project");
  const { skills } = listSkills(user, ws);
  assert.equal(skills.length, 1);
  assert.deepEqual([skills[0].source, skills[0].description], ["project", "from project"]);
});

test("listSkills: invalid name, missing description or duplicate are reported, not fatal", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  skill(dir, "ok", "description: fine");
  skill(dir, "Uppercase", "description: wrong name");
  skill(dir, "no-desc", "name: no-desc");
  skill(dir, "empty", "description:   ");
  skill(dir, "other", "name: ok\ndescription: same name");
  const { skills, problems } = listSkills(tempDir(), ws);
  assert.deepEqual(skills.map((s) => s.name), ["ok"]);
  assert.equal(problems.length, 4);
  assert.ok(problems.some((p) => p.includes("Uppercase") && p.includes("invalid name")));
  assert.ok(problems.some((p) => p.includes("no-desc") && p.includes("description")));
  assert.ok(problems.some((p) => p.includes("empty")));
  assert.ok(problems.some((p) => p.includes("duplicate")));
});

test("listSkills: folders without SKILL.md, loose files, symlinks and SKILL.md symlinks do not count", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  fs.mkdirSync(path.join(dir, "empty"), { recursive: true });
  put(path.join(dir, "file.md"), "x");
  const outside = tempDir();
  skill(outside, "external", "description: outside");
  fs.symlinkSync(path.join(outside, "external"), path.join(dir, "link-folder"));
  fs.mkdirSync(path.join(dir, "link-file"));
  fs.symlinkSync(path.join(outside, "external", "SKILL.md"), path.join(dir, "link-file", "SKILL.md"));
  assert.deepEqual(listSkills(tempDir(), ws), { skills: [], problems: [] });
});

test("listSkills: a new skill applies immediately, without restart", () => {
  const ws = tempDir();
  assert.equal(listSkills(tempDir(), ws).skills.length, 0);
  skill(projectSkillsDir(ws), "new", "description: just created");
  assert.equal(listSkills(tempDir(), ws).skills.length, 1);
});

test("listSkills: past the cap all stay loadable but only the first go in the prompt", () => {
  const ws = tempDir();
  for (let i = 0; i < MAX_SKILLS + 3; i++) skill(projectSkillsDir(ws), `s${String(i).padStart(3, "0")}`, "description: d");
  const { skills, problems } = listSkills(tempDir(), ws);
  assert.equal(skills.length, MAX_SKILLS + 3);
  assert.equal(problems.length, 1);
  const section = skillsPromptSection(skills);
  assert.equal(section.split("\n").filter((l) => l.startsWith("- ")).length, MAX_SKILLS);
  assert.doesNotThrow(() => loadSkill(tempDir(), ws, `s${String(MAX_SKILLS + 2).padStart(3, "0")}`));
});

test("skillsPromptSection: empty without skills; with skills name, description on one line, cut", () => {
  assert.equal(skillsPromptSection([]), "");
  const long = "x".repeat(MAX_DESCRIPTION_CHARS + 50);
  const section = skillsPromptSection([
    { name: "a", description: "one\non  several lines", source: "project", dir: "/d", file: "/d/SKILL.md" },
    { name: "b", description: long, source: "project", dir: "/d", file: "/d/SKILL.md" },
  ]);
  assert.ok(section.startsWith("# Available skills") && section.includes("skill_load"));
  assert.ok(section.includes("- a: one on several lines"));
  assert.ok(section.includes(`- b: ${"x".repeat(MAX_DESCRIPTION_CHARS)}…`) && !section.includes("x".repeat(MAX_DESCRIPTION_CHARS + 1)));
});

test("loadSkill: body without frontmatter, folder and support files (not SKILL.md)", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  skill(dir, "demo", "description: d", "Step 1\nStep 2");
  put(path.join(dir, "demo", "extra.md"), "x");
  put(path.join(dir, "demo", "scripts", "run.sh"), "x");
  const loaded = loadSkill(tempDir(), ws, "demo");
  assert.equal(loaded.body, "Step 1\nStep 2");
  assert.equal(loaded.skill.dir, path.join(dir, "demo"));
  assert.deepEqual(loaded.support, ["extra.md", "scripts/run.sh"]);
});

test("loadSkill: unknown skill lists the available ones; without skills it says so", () => {
  const ws = tempDir();
  assert.throws(() => loadSkill(tempDir(), ws, "x"), /No skills are available/);
  skill(projectSkillsDir(ws), "one", "description: d");
  skill(projectSkillsDir(ws), "two", "description: d");
  assert.throws(() => loadSkill(tempDir(), ws, "three"), /Unknown skill: "three"\. Available: one, two/);
  assert.doesNotThrow(() => loadSkill(tempDir(), ws, "  one  "), "spaces around the name ignored");
});

test("loadSkill: long body truncated, empty body flagged", () => {
  const ws = tempDir();
  skill(projectSkillsDir(ws), "long", "description: d", "a".repeat(MAX_BODY_CHARS + 100));
  assert.equal(loadSkill(tempDir(), ws, "long").body, "a".repeat(MAX_BODY_CHARS) + `\n${TRUNCATED_MARK}`);
  skill(projectSkillsDir(ws), "empty", "description: d", "");
  assert.equal(loadSkill(tempDir(), ws, "empty").body, "(the skill has no instructions)");
});

test("loadSkill: support files are capped and symlinks excluded", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  skill(dir, "big", "description: d");
  for (let i = 0; i < MAX_SUPPORT_FILES + 10; i++) put(path.join(dir, "big", `f${String(i).padStart(3, "0")}.txt`), "x");
  fs.symlinkSync("/etc/hostname", path.join(dir, "big", "link.txt"));
  const { support } = loadSkill(tempDir(), ws, "big");
  assert.equal(support.length, MAX_SUPPORT_FILES);
  assert.ok(!support.includes("link.txt"));
});

test("loadSkill: support files are searched only up to three levels", () => {
  const ws = tempDir();
  const dir = projectSkillsDir(ws);
  skill(dir, "deep", "description: d");
  put(path.join(dir, "deep", "a", "b", "three.txt"), "x");
  put(path.join(dir, "deep", "a", "b", "c", "four.txt"), "x");
  assert.deepEqual(loadSkill(tempDir(), ws, "deep").support, ["a/b/three.txt"]);
});

test("createSkill writes a skill that the loader finds and reads back as it was given, quotes and colons included", () => {
  const root = tempDir();
  const file = createSkill(path.join(root, "skills"), { name: " release-notes ", description: 'Use for "release" notes: short,\n  one line', instructions: "\n1. Read the log.\n---\n2. Write.\n" });
  assert.equal(file, path.join(root, "skills", "release-notes", "SKILL.md"));
  const { skills, problems } = listSkills(root, tempDir());
  assert.deepEqual(problems, []);
  assert.deepEqual(skills.map((s) => [s.name, s.description]), [["release-notes", 'Use for "release" notes: short, one line']]);
  assert.equal(loadSkill(root, tempDir(), "release-notes").body, "1. Read the log.\n---\n2. Write.");
});

test("createSkill refuses a bad name, a missing or long description, no or too long instructions, and a name that exists", () => {
  const root = path.join(tempDir(), "skills");
  const ok = { name: "a-skill", description: "d", instructions: "i" };
  for (const bad of ["", "Bad Name", "../up", "a/b", "-x", "x".repeat(65)]) assert.throws(() => createSkill(root, { ...ok, name: bad }), /Invalid skill name/, bad);
  assert.throws(() => createSkill(root, { ...ok, description: "  " }), /needs a description/);
  assert.throws(() => createSkill(root, { ...ok, description: "d".repeat(MAX_DESCRIPTION_CHARS + 1) }), /description is/);
  assert.throws(() => createSkill(root, { ...ok, instructions: " " }), /needs instructions/);
  assert.throws(() => createSkill(root, { ...ok, instructions: "i".repeat(MAX_BODY_CHARS + 1) }), /instructions are/);
  assert.equal(fs.existsSync(root), false, "nothing is written when the input is refused");
  createSkill(root, ok);
  assert.throws(() => createSkill(root, { ...ok, instructions: "other" }), /already exists/);
  assert.equal(fs.readFileSync(path.join(root, "a-skill", "SKILL.md"), "utf-8").includes("other"), false, "an existing skill is not replaced");
});

test("createSkill writes supporting files next to SKILL.md, and skill_load lists them", () => {
  const root = tempDir();
  const script = "import random\nprint(random.randint(1, 6))\n";
  createSkill(userSkillsDir(root), {
    name: "random",
    description: "Roll a die",
    instructions: "Run python3 roll.py in the skill folder.",
    files: [{ path: "roll.py", content: script }, { path: " lib/util.sh ", content: "echo hi" }],
  });
  const folder = path.join(userSkillsDir(root), "random");
  assert.equal(fs.readFileSync(path.join(folder, "roll.py"), "utf-8"), script);
  assert.equal(fs.readFileSync(path.join(folder, "lib", "util.sh"), "utf-8"), "echo hi");
  assert.deepEqual(loadSkill(root, tempDir(), "random").support, ["lib/util.sh", "roll.py"]);
});

test("createSkill refuses supporting files outside the folder, too deep, too many, too long, doubled or named SKILL.md, and writes nothing", () => {
  const root = path.join(tempDir(), "skills");
  const ok = { name: "a-skill", description: "d", instructions: "i" };
  const one = (p: string, content = "x") => ({ ...ok, files: [{ path: p, content }] });
  for (const bad of ["", " ", "../up.py", "a/../../b", "/etc/passwd", "a//b", "./a", "a\\b", "a\0b"]) {
    assert.throws(() => createSkill(root, one(bad)), /Invalid supporting file path/, JSON.stringify(bad));
  }
  assert.throws(() => createSkill(root, one("a/b/c/d.py")), /levels deep/);
  assert.throws(() => createSkill(root, one("skill.MD")), /SKILL.md is written/);
  assert.throws(() => createSkill(root, one("big.txt", "x".repeat(MAX_SUPPORT_FILE_CHARS + 1))), /characters/);
  assert.throws(() => createSkill(root, { ...ok, files: [{ path: "a.py", content: "" }, { path: "A.py", content: "" }] }), /given twice/);
  const many = Array.from({ length: MAX_SUPPORT_FILES + 1 }, (_, i) => ({ path: `f${i}.txt`, content: "" }));
  assert.throws(() => createSkill(root, { ...ok, files: many }), /supporting files: up to/);
  assert.equal(fs.existsSync(root), false, "nothing is written when a file is refused");
});

test("createSkill removes the new folder when a supporting file cannot be written", () => {
  const root = path.join(tempDir(), "skills");
  // "a" is written as a file, so "a/b.txt" cannot be: the whole skill goes away.
  const files = [{ path: "a", content: "" }, { path: "a/b.txt", content: "" }];
  assert.throws(() => createSkill(root, { name: "half", description: "d", instructions: "i", files }));
  assert.equal(fs.existsSync(path.join(root, "half")), false);
});

test("planSkillUpdate changes one passage, keeps the rest and other frontmatter keys, and writes nothing until asked", () => {
  const user = tempDir();
  const ws = tempDir();
  const file = skill(projectSkillsDir(ws), "notes", "name: notes\ndescription: \"Take notes\"\nlicense: MIT", "1. Open the file.\n2. Write a line.");
  const found = findSkill(user, ws, "notes");
  const plan = planSkillUpdate(found, { oldText: "Write a line.", newText: "Write two lines." });
  assert.equal(fs.readFileSync(file, "utf-8").includes("two lines"), false, "planning does not write");
  writeSkillUpdate(found, plan);
  const loaded = loadSkill(user, ws, "notes");
  assert.equal(loaded.body, "1. Open the file.\n2. Write two lines.");
  assert.equal(loaded.skill.description, "Take notes");
  assert.equal(parseFrontmatter(fs.readFileSync(file, "utf-8")).meta.license, "MIT");
});

test("planSkillUpdate replaces the whole instructions or only the description, with the same limits as createSkill", () => {
  const root = tempDir();
  createSkill(userSkillsDir(root), { name: "a-skill", description: "old", instructions: "old body" });
  const found = findSkill(root, tempDir(), "a-skill");
  assert.equal(planSkillUpdate(found, { instructions: " new body " }).body, "new body");
  const described = planSkillUpdate(found, { description: 'Use "it"\n now' });
  assert.deepEqual([described.description, described.body], ['Use "it" now', "old body"]);
  writeSkillUpdate(found, described);
  assert.equal(findSkill(root, tempDir(), "a-skill").description, 'Use "it" now');
  assert.throws(() => planSkillUpdate(found, {}), /Nothing to change/);
  assert.throws(() => planSkillUpdate(found, { oldText: "missing", newText: "x" }), /not in the skill/);
  assert.throws(() => planSkillUpdate(found, { oldText: "", newText: "x" }), /old_text is empty/);
  assert.throws(() => planSkillUpdate(found, { instructions: "a", oldText: "old" }), /not both/);
  assert.throws(() => planSkillUpdate(found, { instructions: "  " }), /needs instructions/);
  assert.throws(() => planSkillUpdate(found, { description: "d".repeat(MAX_DESCRIPTION_CHARS + 1) }), /description is/);
});

test("planSkillUpdate refuses an old_text that appears more than once", () => {
  const root = tempDir();
  createSkill(userSkillsDir(root), { name: "twice", description: "d", instructions: "step\nstep" });
  assert.throws(() => planSkillUpdate(findSkill(root, tempDir(), "twice"), { oldText: "step", newText: "x" }), /appears 2 times/);
});

test("findSkill picks the project skill on a clash, and deleteSkill removes the folder with its files", () => {
  const user = tempDir();
  const ws = tempDir();
  skill(userSkillsDir(user), "same", "description: user one");
  skill(projectSkillsDir(ws), "same", "description: project one");
  put(path.join(projectSkillsDir(ws), "same", "extra", "ref.md"), "x");
  const found = findSkill(user, ws, "same");
  assert.equal(found.source, "project");
  deleteSkill(found);
  assert.equal(fs.existsSync(path.join(projectSkillsDir(ws), "same")), false);
  assert.equal(findSkill(user, ws, "same").source, "user", "the user skill shows through once the project one is gone");
  assert.throws(() => findSkill(user, ws, "nope"), /Unknown skill/);
});

const createAndRead = () => {
  const user = tempDir();
  createSkill(userSkillsDir(user), { name: "plain", description: "d", instructions: "i" });
  return listSkills(user, tempDir()).skills[0];
};

test("argument-hint: read from the frontmatter, written by createSkill, changed or removed by planSkillUpdate", () => {
  const user = tempDir();
  const file = createSkill(userSkillsDir(user), { name: "fix", description: "fixes", instructions: "do it", argumentHint: "  <issue>\n [--draft] " });
  assert.match(fs.readFileSync(file, "utf-8"), /^argument-hint: "<issue> \[--draft\]"$/m);
  const ws = tempDir();
  const read = () => listSkills(user, ws).skills;
  const [skill] = read();
  assert.equal(skill.argumentHint, "<issue> [--draft]");

  writeSkillUpdate(skill, planSkillUpdate(skill, { argumentHint: "<n>" }));
  assert.equal(read()[0].argumentHint, "<n>");
  assert.equal(read()[0].description, "fixes", "the rest stays");
  writeSkillUpdate(skill, planSkillUpdate(read()[0], { argumentHint: "" }));
  assert.equal("argumentHint" in read()[0], false);
  assert.ok(!fs.readFileSync(skill.file, "utf-8").includes("argument-hint"));

  assert.throws(() => createSkill(tempDir(), { name: "long", description: "d", instructions: "i", argumentHint: "x".repeat(101) }), /argument hint is 101 characters/);
  assert.throws(() => planSkillUpdate(read()[0], { argumentHint: "y".repeat(101) }), /argument hint is 101 characters/);
  assert.equal("argumentHint" in createAndRead(), false, "no hint, no key");
  const long = tempDir();
  createSkill(userSkillsDir(long), { name: "cut", description: "d", instructions: "i" });
  fs.writeFileSync(path.join(userSkillsDir(long), "cut", "SKILL.md"), `---\ndescription: d\nargument-hint: ${"z".repeat(150)}\n---\ni`);
  assert.equal(listSkills(long, ws).skills[0].argumentHint, "z".repeat(100), "a hand-written long hint is cut");
});

