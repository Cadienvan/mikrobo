export type DiffLine = { type: "context" | "add" | "remove"; text: string };
export type Hunk = { lines: DiffLine[] };
export type EditView =
  | { mode: "diff"; hunks: Hunk[]; added: number; removed: number }
  | { mode: "json"; text: string };

const MAX_LINES = 2000;

export function lineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText === "" ? [] : oldText.split("\n");
  const b = newText === "" ? [] : newText.split("\n");
  if (a.length > MAX_LINES || b.length > MAX_LINES) {
    return [...a.map((text) => ({ type: "remove" as const, text })), ...b.map((text) => ({ type: "add" as const, text }))];
  }
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: "context", text: a[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ type: "remove", text: a[i++] });
    else out.push({ type: "add", text: b[j++] });
  }
  while (i < a.length) out.push({ type: "remove", text: a[i++] });
  while (j < b.length) out.push({ type: "add", text: b[j++] });
  return out;
}

function view(pairs: [string, string][]): EditView {
  const hunks = pairs.map(([oldText, newText]) => ({ lines: lineDiff(oldText, newText) }));
  const count = (type: DiffLine["type"]) => hunks.reduce((n, h) => n + h.lines.filter((l) => l.type === type).length, 0);
  return { mode: "diff", hunks, added: count("add"), removed: count("remove") };
}

const isText = (value: unknown): value is string => typeof value === "string";

export function editView(name: string, args: Record<string, unknown>): EditView {
  const json = (): EditView => ({ mode: "json", text: JSON.stringify(args, null, 2) });
  if (name === "write_file") return isText(args.content) ? view([["", args.content]]) : json();
  if (name !== "edit_file") return json();
  if (args.old_texts !== undefined || args.new_texts !== undefined) {
    const { old_texts: olds, new_texts: news } = args;
    if (!Array.isArray(olds) || !Array.isArray(news) || olds.length !== news.length) return json();
    if (!olds.every(isText) || !news.every(isText)) return json();
    return view(olds.map((o, k) => [o, news[k]]));
  }
  if (!isText(args.new_text)) return json();
  return view([[isText(args.old_text) ? args.old_text : "", args.new_text]]);
}
