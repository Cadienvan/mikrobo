import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMention, applySuggestion, argumentHint, matchFiles, matches, mentionToken, slashToken } from "./suggest.js";
import type { Suggestion } from "./protocol.js";

const all: Suggestion[] = [
  { name: "model", description: "m", kind: "command" },
  { name: "skills", description: "s", kind: "command" },
  { name: "setup", description: "u", kind: "command" },
  { name: "random-number-skill", description: "r", kind: "skill" },
  { name: "release-notes", description: "n", kind: "skill" },
];

test("a slash that starts a word is a token, anywhere in the text; one inside a word or a path is not", () => {
  assert.deepEqual(slashToken("/", 1), { start: 0, query: "", atStart: true });
  assert.deepEqual(slashToken("/mo", 3), { start: 0, query: "mo", atStart: true });
  assert.deepEqual(slashToken("  /Mo", 5), { start: 2, query: "mo", atStart: true });
  assert.deepEqual(slashToken("use /ra", 7), { start: 4, query: "ra", atStart: false });
  assert.deepEqual(slashToken("a\n/x", 4), { start: 2, query: "x", atStart: false });
  assert.equal(slashToken("src/utils", 9), null);
  assert.equal(slashToken("/mo del", 7), null, "the word ended");
  assert.equal(slashToken("/a/b", 4), null);
  assert.deepEqual(slashToken("/mo and more", 3), { start: 0, query: "mo", atStart: true }, "only the text before the caret counts");
});

test("at the start commands and skills are offered, in the middle only skills; names that begin with the text come first", () => {
  assert.deepEqual(matches(all, slashToken("/", 1)!).map((s) => s.name), ["model", "skills", "setup", "random-number-skill", "release-notes"]);
  assert.deepEqual(matches(all, slashToken("/s", 2)!).map((s) => s.name), ["skills", "setup", "random-number-skill", "release-notes"], "`s` begins two commands and is inside two skills");
  assert.deepEqual(matches(all, slashToken("x /", 3)!).map((s) => s.name), ["random-number-skill", "release-notes"]);
  assert.deepEqual(matches(all, slashToken("/zzz", 4)!), []);
  const many = Array.from({ length: 50 }, (_, i): Suggestion => ({ name: `s${i}`, description: "", kind: "skill" }));
  assert.equal(matches(many, slashToken("/", 1)!).length, 30);
});

test("choosing one replaces the token, adds a space and puts the caret after it, keeping the rest of the text", () => {
  const text = "use /ra now";
  const token = slashToken(text, 7)!;
  assert.deepEqual(applySuggestion(text, token, 7, "random-number-skill"), { text: "use /random-number-skill now", caret: 25 });
  assert.deepEqual(applySuggestion("/mo", slashToken("/mo", 3)!, 3, "model"), { text: "/model ", caret: 7 });
});

test("mentionToken finds the @word at the caret, at the start or after a space only", () => {
  assert.deepEqual(mentionToken("@sr", 3), { start: 0, query: "sr" });
  assert.deepEqual(mentionToken("fix @src/A", 10), { start: 4, query: "src/a" });
  assert.deepEqual(mentionToken("fix @", 5), { start: 4, query: "" });
  assert.equal(mentionToken("mail@src", 8), null);
  assert.equal(mentionToken("@src done", 9), null);
});

test("matchFiles puts names starting with the query before paths containing it", () => {
  const files = ["src/app.ts", "docs/map.md", "src/web/App.tsx", "README.md"];
  assert.deepEqual(matchFiles(files, "app"), ["src/app.ts", "src/web/App.tsx"]);
  assert.deepEqual(matchFiles(files, "a"), ["src/app.ts", "src/web/App.tsx", "docs/map.md", "README.md"]);
  assert.deepEqual(matchFiles(files, "web/"), ["src/web/App.tsx"]);
});

test("applyMention replaces the token with the path and a space, keeping the rest", () => {
  const text = "fix @ap please";
  assert.deepEqual(applyMention(text, mentionToken(text, 7)!, 7, "src/app.ts"), { text: "fix @src/app.ts please", caret: 16 });
});

test("the argument hint shows after an exact name at the start, until the first argument is typed", () => {
  const list: Suggestion[] = [
    { name: "network", description: "n", kind: "command", hint: "[on|off]" },
    { name: "notes", description: "s", kind: "skill", hint: "<topic>" },
    { name: "context", description: "c", kind: "command" },
  ];
  assert.equal(argumentHint("/network", list), " [on|off]");
  assert.equal(argumentHint("/network ", list), "[on|off]");
  assert.equal(argumentHint("/notes ", list), "<topic>");
  for (const text of ["/network on", "/network  ", "/netw", "/context ", "x /network ", "/network\n", ""]) {
    assert.equal(argumentHint(text, list), null, JSON.stringify(text));
  }
});
