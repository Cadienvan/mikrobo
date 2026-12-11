import { defineTool } from "#tools/models.js";
import { readList, writeList } from "./storage.js";

export default defineTool({
  name: "list_remove",
  description: "Removes one or more items from an existing list (case-insensitive match)",
  parameters: {
    properties: {
      name: { type: "string", description: "Name of the list" },
      items: { type: "array", items: { type: "string" }, description: "Items to remove" },
    },
    required: ["name", "items"],
  },
  exec: async ({ name, items }) => {
    const list = await readList(name);
    const notFound: string[] = [];
    for (const item of items) {
      const index = list.findIndex((entry) => entry.toLowerCase() === item.trim().toLowerCase());
      if (index === -1) {
        notFound.push(item);
      } else {
        list.splice(index, 1);
      }
    }
    await writeList(name, list);
    const missing = notFound.length ? ` Non trovati: ${JSON.stringify(notFound)}.` : "";
    return `Lista "${name}" aggiornata: ${JSON.stringify(list)}.${missing}`;
  },
});
