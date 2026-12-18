import { findModel, modelIssue, scanProviders } from "#agents/catalog.js";
import { EFFORTS, Effort, isEffort, loadConfig, setTierConfig } from "#config.js";
import { SUPPORTED_TYPES } from "../providers/registry.js";
import { ProviderView, SetupView, describeSetup, removeProvider, saveProvider } from "../setup.js";
import { Command } from "./models.js";

const providerLine = (p: ProviderView): string => {
  const key = p.key === "none" ? "" : p.key === "saved" ? ", key saved" : `, key from $${p.keyEnv}${p.keyMissing ? " (NOT SET)" : ""}`;
  const state = p.error ? `not answering: ${p.error}` : `${p.usable} usable model${p.usable === 1 ? "" : "s"}`;
  return `- ${p.id} (${p.type}, ${p.baseUrl}, ${p.remote ? "remote: prompts and files leave this machine" : "local"}${key}): ${state}`;
};

function describe(view: SetupView): string {
  const usable = view.models.filter((m) => !m.issue);
  const lines = ["Providers:", ...(view.providers.length ? view.providers.map(providerLine) : ["- none"]), ""];
  lines.push(usable.length ? `Models you can use:\n${usable.map((m) => `- ${m.name}`).join("\n")}` : "No usable model found.");
  lines.push("");
  if (!view.needed) return `${lines.join("\n")}\nThe medium tier is set: \`/model\` shows the tiers.`;
  if (view.suggested) lines.push(`Only one model is usable: \`/setup ${view.suggested}\` makes it the medium tier.`);
  else if (usable.length) lines.push("Choose the model for the medium tier, the one every tab and sub-agent starts from: `/setup <model> [--effort off|low|medium|high]`.");
  else if (!view.providers.some((p) => p.type === "ollama" && !p.error)) lines.push("No Ollama answers. Start it and run `/setup` again, or add another provider.");
  lines.push(`Another provider: \`/provider add <name> <${SUPPORTED_TYPES.join("|")}> [--url <address>] [--key-env <VARIABLE>] [--models a,b]\`. Keys are never typed here: use the variable that holds it, or the setup page.`);
  return lines.join("\n");
}

function parse(args: string): { words: string[]; flags: Map<string, string> } {
  const tokens = args.trim().split(/\s+/).filter(Boolean);
  const words: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].startsWith("--")) flags.set(tokens[i].slice(2), tokens[++i] ?? "");
    else words.push(tokens[i]);
  }
  return { words, flags };
}

export const setup: Command = {
  name: "setup",
  description: "Find the available models and choose the one for the medium tier",
  usage: "/setup [model] [--effort off|low|medium|high]",
  details: [
    "`/setup`: the providers that answer and the models you can use (a local Ollama is looked for on its own)",
    "`/setup <model>`: makes it the medium tier, the model every tab and sub-agent starts from; high and low use it until you set them with `/model <name> --tier high|low`",
  ],
  ephemeral: true,
  async run(args) {
    const { words, flags } = parse(args);
    if (!words.length) return describe(await describeSetup());
    if (words.length > 1) throw new Error("Use `/setup <model>`: one model name.");
    const effort = flags.get("effort");
    if (effort !== undefined && !isEffort(effort)) throw new Error(`Invalid effort: ${effort || "(missing)"}. Use ${EFFORTS.join(", ")}.`);

    const { models } = await scanProviders();
    const found = findModel(models, words[0]);
    if ("error" in found) throw new Error(found.error);
    const issue = modelIssue(models, found.ref);
    if (issue) throw new Error(`Model not usable (${issue}): ${words[0]}. Use \`/setup\` for the list.`);
    setTierConfig("medium", { model: found.ref, ...(effort !== undefined ? { effort: effort as Effort } : {}) });
    const tier = loadConfig().models.medium;
    return `Medium tier: ${tier?.model} · effort ${tier?.effort ?? "default"}. You can start working; high and low use it until you set them.`;
  },
};

export const provider: Command = {
  name: "provider",
  description: "List, add or drop model providers (Ollama, OpenAI- and Anthropic-compatible servers)",
  usage: "/provider [add <name> <type> [--url <address>] [--key-env <VARIABLE>] [--models a,b] [--context <tokens>] | remove <name>]",
  details: [
    "`/provider`: the configured providers and whether they answer",
    `\`/provider add <name> <${SUPPORTED_TYPES.join("|")}>\`: \`--url\` is the server's address (the usual one if left out), \`--key-env\` the environment variable that holds its API key, \`--models\` the models to offer when the server cannot list them, \`--context\` the tokens the model takes (for the usage bar, default 131072)`,
    "keys are not typed in the chat (the page keeps a conversation's text): use `--key-env`, or the setup page for a key saved in the config file",
    "`/provider remove <name>`: only when no tier uses one of its models",
  ],
  ephemeral: true,
  async run(args) {
    const { words, flags } = parse(args);
    const [action, ...rest] = words;
    if (!action) return (await describeSetup()).providers.map(providerLine).join("\n") || "No providers.";

    if (action === "add") {
      const [id, type] = rest;
      if (!id || !type || rest.length > 2) throw new Error(`Use \`/provider add <name> <${SUPPORTED_TYPES.join("|")}> [--url <address>] [--key-env <VARIABLE>] [--models a,b] [--context <tokens>]\`.`);
      if (flags.has("key")) throw new Error("A key is not typed in the chat: it would stay in the page's history. Put it in an environment variable and use `--key-env <VARIABLE>`, or use the setup page.");
      saveProvider({ id, type, baseUrl: flags.get("url"), apiKeyEnv: flags.get("key-env"), models: flags.get("models")?.split(","), contextWindow: flags.has("context") ? Number(flags.get("context")) : undefined });
      const view = (await describeSetup()).providers.find((p) => p.id === id);
      return `Provider ${id} saved.\n${view ? providerLine(view) : ""}`;
    }
    if (action === "remove") {
      if (rest.length !== 1) throw new Error("Use `/provider remove <name>`.");
      removeProvider(rest[0]);
      return `Provider ${rest[0]} removed.`;
    }
    throw new Error(`Unknown action: ${action}. Use \`/provider\`, \`/provider add\` or \`/provider remove\`.`);
  },
};
