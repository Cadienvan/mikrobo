import { defineTool } from "#tools/models.js";
import { listExists, writeList } from "./storage.js";

export default defineTool({
  name: "list_create",
  description: "Creates a new empty list",
  parameters: {
    properties: {
      name: { type: "string", description: "Name of the list (letters, numbers, spaces, - and _)" },
    },
    required: ["name"],
  },
  exec: async ({ name }) => {
    if (await listExists(name)) {
      throw new Error(`La lista "${name}" esiste già`);
    }
    await writeList(name, []);
    return `Lista "${name}" creata`;
  },
});
