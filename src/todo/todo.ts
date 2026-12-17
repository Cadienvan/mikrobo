export type TodoStatus = "pending" | "doing" | "done";
export type TodoItem = { text: string; status: TodoStatus };

export const MAX_TODOS = 30;
const MARKS: Record<string, TodoStatus> = { "[ ]": "pending", "[~]": "doing", "[x]": "done" };
const SYMBOLS: Record<TodoStatus, string> = { pending: "[ ]", doing: "[~]", done: "[x]" };

// Each item is "[ ] text", "[~] text" (in progress) or "[x] text" (done). An empty list clears the list.
export function parseTodos(lines: unknown): TodoItem[] {
  if (!Array.isArray(lines)) throw new Error("items must be a list of strings");
  if (lines.length > MAX_TODOS) throw new Error(`At most ${MAX_TODOS} items`);
  const items = lines.map((line, i): TodoItem => {
    const raw = typeof line === "string" ? line.trim() : "";
    const status = MARKS[raw.slice(0, 3)];
    const text = raw.slice(3).trim();
    if (!status || !text) throw new Error(`Item ${i + 1} is invalid: use "[ ] text", "[~] text" or "[x] text"`);
    return { text, status };
  });
  if (items.filter((item) => item.status === "doing").length > 1) throw new Error("Only one item at a time can be in progress [~]");
  return items;
}

export const countDone = (items: TodoItem[]): number => items.filter((item) => item.status === "done").length;

export const renderTodos = (items: TodoItem[]): string =>
  items.length
    ? `${countDone(items)}/${items.length} done\n` + items.map((item) => `${SYMBOLS[item.status]} ${item.text}`).join("\n")
    : "List cleared";
