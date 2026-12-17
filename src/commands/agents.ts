import { getSubAgent, isActive, killSubAgent, listSubAgents } from "#agents/registry.js";
import { Command } from "./models.js";

export const agents: Command = {
  name: "agents",
  description: "List the sub-agents, show one in detail or stop an active one",
  usage: "/agents [id | kill <id>]",
  details: [
    "`/agents`: all agents, active before completed",
    "`/agents <id>`: details of an agent (a prefix of the id is enough)",
    "`/agents kill <id>`: stops an active agent",
  ],
  async run(args) {
    const [first, second] = args.trim().split(/\s+/);
    const all = listSubAgents();

    const find = (prefix: string) => {
      const matches = all.filter((a) => a.id.startsWith(prefix) || a.id === `agent-${prefix}`);
      return matches.length === 1 ? matches[0] : undefined;
    };

    if (first === "kill") {
      const target = second ? find(second) : undefined;
      if (!target) return `Agent not found or ambiguous: ${second ?? "(missing)"}`;
      return killSubAgent(target.id) ? `Agent ${target.id} stopped` : `Agent ${target.id} had already finished (${target.status})`;
    }

    if (first) {
      const target = find(first);
      if (!target) return `Agent not found or ambiguous: ${first}`;
      return [
        `**${target.id}** · ${target.status}`,
        `- model: ${target.model}${target.effort ? ` · effort ${target.effort}` : ""}${target.tier ? ` · tier ${target.tier}` : ""}`,
        ...(target.error ? [`- error: ${target.error}`] : []),
        `- started: ${new Date(target.startedAt).toLocaleString("en-US")}`,
        `- task: ${target.prompt.length > 300 ? `${target.prompt.slice(0, 300)}…` : target.prompt}`,
      ].join("\n");
    }

    if (!all.length) return "No agents in this session.";
    const sorted = [...all].sort((a, b) => Number(isActive(b)) - Number(isActive(a)));
    return sorted.map((a) => `- \`${a.id}\` · ${a.status} · ${a.model} · ${a.prompt.replace(/\s+/g, " ").slice(0, 60)}`).join("\n");
  },
};

