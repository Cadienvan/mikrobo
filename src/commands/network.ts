import { isNetworkOn, setNetwork } from "#network.js";
import { Command } from "./models.js";

export const network: Command = {
  name: "network",
  description: "Attiva o disattiva la rete per i comandi eseguiti nella sandbox (solo per questa sessione)",
  usage: "/network [on|off]",
  details: [
    "`/network`: mostra lo stato attuale",
    "`/network on|off`: vale per bash e run_code, di tutti gli agenti, fino alla chiusura di MIKROBO",
    "non riguarda web_fetch, che chiede l'approvazione per dominio, né i modelli cloud",
  ],
  async run(args) {
    const arg = args.trim();
    if (arg === "on" || arg === "off") {
      setNetwork(arg === "on");
      return `Rete ${arg === "on" ? "ATTIVA" : "disattivata"} per i comandi in sandbox.`;
    }
    if (arg) return "Usa `/network on` oppure `/network off`.";
    return `Rete per i comandi in sandbox: ${isNetworkOn() ? "ATTIVA" : "disattivata"}.`;
  },
};
