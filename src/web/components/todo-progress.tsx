import type { TodoItem } from "@client/protocol.js";

const SYMBOLS = { pending: "[ ]", doing: "[~]", done: "[x]" };

export function TodoProgress({ items }: { items: TodoItem[] }) {
  if (!items.length) return null;
  const done = items.filter((i) => i.status === "done").length;
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums" title={items.map((i) => `${SYMBOLS[i.status]} ${i.text}`).join("\n")}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-border">
        <div className="h-full bg-success transition-[width]" style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      <span>{done}/{items.length}</span>
    </div>
  );
}
