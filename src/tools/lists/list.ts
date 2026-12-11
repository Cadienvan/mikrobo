import { defineTool } from "#tools/models.js";
import { listNames, readList } from "./storage.js";

export default defineTool({
  name: "list_index",
  description:
    "Lists all existing lists with their number of items. " +
    "If a list name is given, returns the items of that list instead",
  parameters: {
    properties: {
      name: { type: "string", description: "Name of a list to read (omit to list all lists)" },
    },
  },
  exec: async ({ name }) => {
    if (name) {
      return JSON.stringify(await readList(name));
    }
    const names = await listNames();
    if (!names.length) return "Nessuna lista";
    const summary = await Promise.all(names.map(async (listName) => ({
      name: listName,
      items: (await readList(listName)).length,
    })));
    return JSON.stringify(summary);
  },
});
