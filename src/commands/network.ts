import { isNetworkOn, setNetwork } from "#network.js";
import { Command } from "./models.js";

export const network: Command = {
  name: "network",
  description: "Turn network access on or off for commands run in the sandbox (this session only)",
  usage: "/network [on|off]",
  details: [
    "`/network`: shows the current state",
    "`/network on|off`: applies to bash and run_code, for all agents, until MIKROBO exits",
    "does not affect web_fetch, which asks for approval per domain, nor cloud models",
  ],
  async run(args) {
    const arg = args.trim();
    if (arg === "on" || arg === "off") {
      setNetwork(arg === "on");
      return `Network ${arg === "on" ? "ON" : "off"} for sandbox commands.`;
    }
    if (arg) return "Use `/network on` or `/network off`.";
    return `Network for sandbox commands: ${isNetworkOn() ? "ON" : "off"}.`;
  },
};
