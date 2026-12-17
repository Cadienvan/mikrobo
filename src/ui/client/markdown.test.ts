import { test } from "node:test";
import assert from "node:assert/strict";
import { inline, parseMarkdown, type Inline } from "./markdown.js";

const texts = (nodes: Inline[]): string =>
  nodes.map((n) => (n.type === "text" || n.type === "code" ? n.text : texts(n.children))).join("");

test("block types", () => {
  const blocks = parseMarkdown("# Title\n\npara one\nline two\n\n- a\n- b\n\n1. x\n\n> quote\n\n| h1 | h2 |\n|---|---|\n| c1 | c2 |\n\n```ts\nconst x = 1;\n```");
  assert.deepEqual(blocks.map((b) => b.type), ["heading", "paragraph", "list", "list", "quote", "table", "code"]);
  const [h, p, ul, ol, , table, code] = blocks;
  assert.ok(h.type === "heading" && h.level === 1);
  assert.ok(p.type === "paragraph" && texts(p.children) === "para one\nline two");
  assert.ok(ul.type === "list" && !ul.ordered && ul.items.length === 2);
  assert.ok(ol.type === "list" && ol.ordered);
  assert.ok(table.type === "table" && texts(table.head[1]) === "h2" && texts(table.rows[0][0]) === "c1");
  assert.ok(code.type === "code" && code.lang === "ts" && code.text === "const x = 1;");
});

test("an unclosed fence takes the rest of the text", () => {
  const [code] = parseMarkdown("```\na\nb");
  assert.ok(code.type === "code" && code.text === "a\nb");
});

test("pipes without a rule line are a paragraph, not a table", () => {
  assert.equal(parseMarkdown("| a |\n| b |")[0].type, "paragraph");
});

test("inline code, strong, em and links nest", () => {
  const nodes = inline("use `x*y*` and **bold** *it* [**docs**](https://e.com/a)");
  assert.deepEqual(nodes.map((n) => n.type), ["text", "code", "text", "strong", "text", "em", "text", "link"]);
  const code = nodes[1];
  assert.ok(code.type === "code" && code.text === "x*y*");
  const link = nodes[7];
  assert.ok(link.type === "link" && link.href === "https://e.com/a" && link.children[0].type === "strong");
});

test("html stays text, and only http(s) links become links", () => {
  const nodes = inline('<script>alert(1)</script> <img src=x onerror="a"> [x](javascript:alert(1)) [y](data:text/html,hi)');
  assert.ok(nodes.every((n) => n.type === "text"));
  assert.match(texts(nodes), /<script>alert\(1\)<\/script>/);
});
