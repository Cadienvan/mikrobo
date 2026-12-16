#!/usr/bin/env node
import { Message } from "ollama";
import * as readline from "node:readline/promises";
import { runSteps } from "./agents/run-steps.js";
import { getModel } from "./agents/model.js";
import { resetLastUsage } from "./agents/usage.js";
import { newSession } from "./agents/sessions.js";
import { runCommand } from "./commands/index.js";
import { bindTerminal, hasPending, setInputActive, settled } from "./approvals.js";
import { emit } from "./agents/activity.js";
import { MAIN_AGENT_ID, POLL_INTERVAL_MS } from "./agents/constants.js";
import { toConversationMessage } from "./agents/mailbox.js";
import { drainMainInbox } from "./agents/registry.js";
import tools from './tools/index.js';
import { onWebInput, takeWebInput } from "./ui/inbox.js";
import { startUi } from "./ui/server.js";

const WORKSPACE = process.cwd();

// Waits for the user's input, but gives up as soon as a sub-agent writes to main.
// Anche un messaggio scritto nella pagina web interrompe l'attesa: terminale e web sono due ingressi dello stesso input.
type Input = { input?: string; source: "terminal" | "web"; received: Message[] };

async function waitForInputOrAgents(rl: readline.Interface): Promise<Input> {
  const queued = takeWebInput();
  if (queued !== undefined) return { input: queued, source: "web", received: [] };

  const received: Message[] = [];
  const controller = new AbortController();
  let polling = false;

  const timer = setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      const incoming = await drainMainInbox();
      if (incoming.length || hasPending()) {
        for (const message of incoming) received.push(toConversationMessage(message));
        controller.abort();
      }
    } finally {
      polling = false;
    }
  }, POLL_INTERVAL_MS);

  onWebInput(() => controller.abort());

  try {
    setInputActive(true);
    const input = await rl.question("\nTu: ", { signal: controller.signal });
    return { input, source: "terminal", received };
  } catch (err: any) {
    if (err.name !== "AbortError") throw err;
    const web = takeWebInput();
    return { input: web, source: "web", received };
  } finally {
    onWebInput(null);
    clearInterval(timer);
    setInputActive(false);
  }
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const messages: Message[] = [
    {
      role: "system",
      content:
        "Sei MIKROBO, un coordinatore di agenti locale che opera in un loop. " +
        "Hai un contesto limitato e prezioso: non riempirlo. " +
        "Il tuo lavoro principale è delegare con agent_spawn: esplorare cartelle, leggere file, scrivere o modificare codice, " +
        "eseguire codice e fare ricerche vanno affidati a sub-agent, che lavorano in parallelo in un contesto proprio. " +
        "Fai da solo solo ciò che è banale (una risposta diretta, una lettura minuscola). " +
        "Dai a ogni sub-agent istruzioni complete e autosufficienti (non vede questa conversazione) " +
        "e chiedi risposte brevi, con solo il risultato utile. " +
        "Scegli il modello del sub-agent in base all'impatto del compito: chiama models_list per vedere i tier configurati, " +
        "poi usa tier \"low\" per lavoro meccanico (cercare, leggere, riassumere), \"medium\" per implementazioni normali, " +
        "\"high\" per ragionamento complesso, decisioni di design o modifiche rischiose. " +
        "Hai comunque a disposizione list_files, read_file, write_file, edit_file, delete_file " +
        "(delete_file funziona solo dentro la cartella di lavoro), run_code per JavaScript e bash per comandi di shell: " +
        "bash e run_code girano in una sandbox (scrittura solo nella cartella di lavoro, rete di norma spenta) " +
        "e ogni esecuzione richiede l'approvazione dell'utente, quindi usali con parsimonia e un comando alla volta. " +
        "I messaggi dei sub-agent arrivano come \"[messaggio da agent-N]\" e puoi rispondere con agent_send. " +
        "L'utente parla solo con te: i sub-agent lavorano in background e l'utente li vede solo in una vista laterale. " +
        "Quando ricevi i loro risultati, rielaborali e rispondi tu all'utente, senza chiedergli di parlare con loro. " +
        "Quando hai completato il compito, rispondi all'utente in modo conciso.",
    },
  ];

  bindTerminal(rl);
  newSession();
  const uiUrl = await startUi();
  console.log(`MIKROBO (${getModel()}) attivo in: ${WORKSPACE}`);
  console.log(`Pagina web (conversazione, approvazioni, agenti): ${uiUrl}`);

  while (true) {
    const { input, source, received } = await waitForInputOrAgents(rl);
    await settled();
    if (input === undefined && !received.length) continue;

    if (input !== undefined) {
      if (!input.trim()) continue;
      const commandOutput = await runCommand(input.trim(), {
        messages,
        resetMessages: (history) => {
          messages.splice(1, messages.length, ...history);
          resetLastUsage();
        },
      });
      if (commandOutput !== null) {
        if (source === "terminal") emit(MAIN_AGENT_ID, "user", input);
        emit(MAIN_AGENT_ID, "command", commandOutput);
        continue;
      }
      messages.push({ role: "user", content: input });
      if (source === "terminal") emit(MAIN_AGENT_ID, "user", input);
    }
    messages.push(...received);

    const { hitLimit } = await runSteps({
      context: { agentId: MAIN_AGENT_ID },
      messages,
      tools,
      rl,
      beforeStep: async () => {
        for (const message of await drainMainInbox()) messages.push(toConversationMessage(message));
      },
    });

    if (hitLimit) {
      console.log("\n[Harness] Raggiunto il limite massimo di step consecutivi.");
    }
  }
}

main();
