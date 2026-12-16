export type TodoStatus = "pending" | "doing" | "done";
export type TodoItem = { text: string; status: TodoStatus };

export const MAX_TODOS = 30;
const MARKS: Record<string, TodoStatus> = { "[ ]": "pending", "[~]": "doing", "[x]": "done" };
const SYMBOLS: Record<TodoStatus, string> = { pending: "[ ]", doing: "[~]", done: "[x]" };

// Ogni voce è "[ ] testo", "[~] testo" (in corso) o "[x] testo" (fatta). Una lista vuota svuota l'elenco.
export function parseTodos(lines: unknown): TodoItem[] {
  if (!Array.isArray(lines)) throw new Error("items deve essere una lista di stringhe");
  if (lines.length > MAX_TODOS) throw new Error(`Al massimo ${MAX_TODOS} voci`);
  const items = lines.map((line, i): TodoItem => {
    const raw = typeof line === "string" ? line.trim() : "";
    const status = MARKS[raw.slice(0, 3)];
    const text = raw.slice(3).trim();
    if (!status || !text) throw new Error(`Voce ${i + 1} non valida: usa "[ ] testo", "[~] testo" o "[x] testo"`);
    return { text, status };
  });
  if (items.filter((item) => item.status === "doing").length > 1) throw new Error("Una sola voce alla volta può essere in corso [~]");
  return items;
}

export const countDone = (items: TodoItem[]): number => items.filter((item) => item.status === "done").length;

export const renderTodos = (items: TodoItem[]): string =>
  items.length
    ? `${countDone(items)}/${items.length} fatte\n` + items.map((item) => `${SYMBOLS[item.status]} ${item.text}`).join("\n")
    : "Elenco svuotato";
