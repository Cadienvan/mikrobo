#!/usr/bin/env node
import { Message } from "ollama";
import * as readline from "node:readline/promises";
import { MODEL, runSteps } from "./agents/run-steps.js";
import { bindTerminal, hasPending, setInputActive, settled } from "./approvals.js";
import { emit, resetActivity } from "./agents/activity.js";
import { MAIN_AGENT_ID, POLL_INTERVAL_MS } from "./agents/constants.js";
import { toConversationMessage } from "./agents/mailbox.js";
import { drainMainInbox } from "./agents/registry.js";
import tools from './tools/index.js';
import { startUi } from "./ui/server.js";

const WORKSPACE = process.cwd();

// Waits for the user's input, but gives up as soon as a sub-agent writes to main.
async function waitForInputOrAgents(
  rl: readline.Interface
): Promise<{ input?: string; received: Message[] }> {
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

  try {
    setInputActive(true);
    const input = await rl.question("\nTu: ", { signal: controller.signal });
    return { input, received };
  } catch (err: any) {
    if (err.name !== "AbortError") throw err;
    return { received };
  } finally {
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
        "Sei un coding agent locale che opera in un loop. " +
        "Usa i tool a tua disposizione quando necessario. " +
        "Lavori nella cartella corrente: esplora, leggi, scrivi, modifica ed elimina file con list_files, read_file, " +
        "write_file, edit_file, delete_file " +
        "(delete_file funziona solo dentro la cartella di lavoro) ed esegui codice JavaScript con run_code. " +
        "Puoi delegare compiti in parallelo con agent_spawn: i messaggi dei sub-agent arrivano come messaggi " +
        "\"[messaggio da agent-N]\" e puoi rispondere con agent_send. " +
        "L'utente parla solo con te: i sub-agent lavorano in background e l'utente li vede solo in una vista laterale. " +
        "Quando ricevi i loro risultati, rielaborali e rispondi tu all'utente, senza chiedergli di parlare con loro. " +
        "Quando hai completato il compito, rispondi all'utente in modo conciso.",
    },
  ];

  bindTerminal(rl);
  resetActivity();
  const uiUrl = await startUi();
  console.log(`MIKROBO (${MODEL}) attivo in: ${WORKSPACE}`);
  console.log(`Vista agenti: ${uiUrl}`);

  while (true) {
    const { input, received } = await waitForInputOrAgents(rl);
    await settled();
    if (input === undefined && !received.length) continue;

    if (input !== undefined) {
      if (!input.trim()) continue;
      messages.push({ role: "user", content: input });
      emit(MAIN_AGENT_ID, "user", input);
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
