const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", hellip: "…", mdash: "—", ndash: "–",
  laquo: "«", raquo: "»", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", bull: "•", middot: "·", euro: "€", rarr: "→", larr: "←",
  agrave: "à", egrave: "è", eacute: "é", igrave: "ì", ograve: "ò", ugrave: "ù", Agrave: "À", Egrave: "È", Eacute: "É",
};

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,10}));/gi, (match, decimal, hex, name) => {
    if (name) return ENTITIES[name] ?? match;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

// Bare-bones conversion, no dependencies: headings, lists and blocks; links and images remain only as text.
// The regexes stop at the next "<" or at the end of the text: they stay linear even on deliberately malformed HTML.
export function htmlToText(html: string): { title: string; text: string } {
  const title = decodeEntities(html.match(/<title\b[^<>]*>([^<]*)/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const preformatted: string[] = [];
  const text = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[^<>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ")
    .replace(/<pre\b[^<>]*>([\s\S]*?)(?:<\/pre\s*>|$)/gi, (_match, code: string) => {
      preformatted.push(code.replace(/<br\b[^<>]*>/gi, "\n").replace(/<[^<>]*>/g, ""));
      return `\n\u0000${preformatted.length - 1}\u0000\n`;
    })
    .replace(/\s+/g, " ")
    .replace(/<h([1-6])\b[^<>]*>/gi, (_match, level: string) => `\n\n${"#".repeat(Number(level))} `)
    .replace(/<li\b[^<>]*>/gi, "\n- ")
    .replace(/<\/t[dh]\s*>/gi, " | ")
    .replace(/<br\b[^<>]*>|<\/?(?:div|section|article|header|footer|nav|main|aside|ul|ol|table|tr|form|dt|dd)\b[^<>]*>/gi, "\n")
    .replace(/<\/?(?:p|h[1-6]|blockquote)\b[^<>]*>/gi, "\n\n")
    .replace(/<\/?[a-z][^<>]*>|<![^<>]*>/gi, "")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\u0000(\d+)\u0000/g, (_match, index: string) => `\`\`\`\n${preformatted[Number(index)]?.trim() ?? ""}\n\`\`\``);
  return { title, text: decodeEntities(text).trim() };
}
