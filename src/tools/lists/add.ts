import { defineTool } from "#tools/models.js";
import { readList, writeList } from "./storage.js";

export default defineTool({
  name: "list_add",
  description: "Adds one or more items to an existing list",
  parameters: {
    properties: {
      name: { type: "string", description: "Name of the list" },
      items: { type: "array", items: { type: "string" }, description: "Items to add" },
    },
    required: ["name", "items"],
  },
  exec: async ({ name, items }) => {
    const list = [...(await readList(name)), ...items];
    await writeList(name, list);
    return `Lista "${name}" aggiornata: ${JSON.stringify(list)}`;
  },
});
