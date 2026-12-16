import { setTimeout } from "node:timers/promises";
import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "sleep",
  description: "Waits for the given number of seconds, then returns",
  parameters: {
    properties: {
      seconds: { type: "number", description: "Seconds to wait" },
    },
    required: ["seconds"],
  },
  exec: async ({ seconds }, { signal }) => {
    if (!(seconds >= 0)) {
      throw new Error(`Numero di secondi non valido: ${seconds}`);
    }
    await setTimeout(seconds * 1000, undefined, { signal });
    return `Atteso ${seconds} secondi`;
  },
});
