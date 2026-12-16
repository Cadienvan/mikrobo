import { emit } from "../../agents/activity.js";
import { countDone, parseTodos, renderTodos } from "../../todo/todo.js";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "todo_set",
  description:
    "Keeps your own to-do list, shown to the user as a progress bar. Use it for work of three or more steps, not for simple answers. " +
    "Send the WHOLE list every time (it replaces the previous one). Each item starts with a mark: " +
    "\"[ ] text\" to do, \"[~] text\" in progress (at most one at a time), \"[x] text\" done. " +
    "Update it as you go: mark an item done as soon as it is, and start the next one. Send an empty list to clear it.",
  parameters: {
    properties: {
      items: { type: "array", items: { type: "string" }, description: "All items, each with its [ ] / [~] / [x] mark" },
    },
    required: ["items"],
  },
  exec: async ({ items }, { agentId }) => {
    const list = parseTodos(items);
    emit(agentId, "todo", `${countDone(list)}/${list.length}`, undefined, undefined, { items: list });
    return renderTodos(list);
  },
});
