import { defineTool } from "#tools/models.js";

export default defineTool({
  name: "date",
  description:
    "Returns the current date and time in Europe/Rome as YYYY-MM-DD HH:mm:ss, optionally shifted by a number of days. " +
    "Always use it for any question about today, yesterday, tomorrow or other relative dates: you do not know the current date.",
  parameters: {
    properties: {
      days_offset: {
        type: "integer",
        description: "Days to add to today: 0 for today, -1 for yesterday, 1 for tomorrow, -7 for a week ago, and so on",
      },
    },
  },
  exec: async ({ days_offset = 0 }) => {
    const rome = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Rome" });
    const shifted = new Date(`${rome.replace(" ", "T")}Z`);
    shifted.setUTCDate(shifted.getUTCDate() + days_offset);
    return shifted.toISOString().slice(0, 19).replace("T", " ");
  },
});
