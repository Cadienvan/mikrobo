export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] };

export type Block =
  | { type: "paragraph"; children: Inline[] }
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "quote"; children: Inline[] }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }
  | { type: "code"; lang: string; text: string };

const LIST = /^\s*([-*+]|\d+\.)\s+/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|[\s:|-]+\|\s*$/;
const PARAGRAPH_END = /^(`{3}|#{1,6}\s|>|\s*([-*+]|\d+\.)\s)/;

// Order matters: code spans first, so nothing inside them is parsed.
const INLINE_RULES: { re: RegExp; make: (m: RegExpExecArray) => Inline }[] = [
  { re: /`([^`]+)`/, make: (m) => ({ type: "code", text: m[1] }) },
  { re: /\[([^\]]+)\]\((https?:[^)\s]+)\)/, make: (m) => ({ type: "link", href: m[2], children: inline(m[1]) }) },
  { re: /\*\*([^*]+)\*\*/, make: (m) => ({ type: "strong", children: inline(m[1]) }) },
  { re: /\*([^*\s][^*]*)\*/, make: (m) => ({ type: "em", children: inline(m[1]) }) },
];

export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  let rest = text;
  while (rest) {
    let best: { index: number; length: number; node: Inline } | null = null;
    for (const rule of INLINE_RULES) {
      const m = rule.re.exec(rest);
      if (m && (!best || m.index < best.index)) best = { index: m.index, length: m[0].length, node: rule.make(m) };
    }
    if (!best) {
      out.push({ type: "text", text: rest });
      break;
    }
    if (best.index) out.push({ type: "text", text: rest.slice(0, best.index) });
    out.push(best.node);
    rest = rest.slice(best.index + best.length);
  }
  return out;
}

export function parseMarkdown(src: string): Block[] {
  const out: Block[] = [];
  const lines = src.replace(/\r/g, "").split("\n");
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    const fence = l.match(/^`{3}(.*)$/);
    if (fence) {
      const code: string[] = [];
      for (i++; i < lines.length && !/^`{3}/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      out.push({ type: "code", lang: fence[1].trim(), text: code.join("\n") });
      continue;
    }
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      out.push({ type: "heading", level: h[1].length, children: inline(h[2]) });
      i++;
      continue;
    }
    if (LIST.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items: Inline[][] = [];
      for (; i < lines.length && LIST.test(lines[i]); i++) items.push(inline(lines[i].replace(LIST, "")));
      out.push({ type: "list", ordered, items });
      continue;
    }
    if (/^>\s?/.test(l)) {
      const quote: string[] = [];
      for (; i < lines.length && /^>\s?/.test(lines[i]); i++) quote.push(lines[i].replace(/^>\s?/, ""));
      out.push({ type: "quote", children: inline(quote.join("\n")) });
      continue;
    }
    if (TABLE_ROW.test(l) && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
      const head = cells(l);
      i += 2;
      const rows: Inline[][][] = [];
      for (; i < lines.length && TABLE_ROW.test(lines[i]); i++) rows.push(cells(lines[i]));
      out.push({ type: "table", head, rows });
      continue;
    }
    if (!l.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i].trim() && !PARAGRAPH_END.test(lines[i]); i++) para.push(lines[i]);
    if (!para.length) para.push(lines[i++]);
    out.push({ type: "paragraph", children: inline(para.join("\n")) });
  }
  return out;
}
