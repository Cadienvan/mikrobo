import { Message } from "ollama";
import * as readline from "node:readline/promises";
import { MODEL, runSteps } from "./agents/run-steps.js";
import { MAIN_AGENT_ID, POLL_INTERVAL_MS, toConversationMessage } from "./agents/mailbox.js";
import { drainMainInbox } from "./agents/registry.js";
import tools from './tools/index.js';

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
      if (incoming.length) {
        for (const message of incoming) {
          console.log(`\n[${message.from} → ${message.to}] ${message.content}`);
          received.push(toConversationMessage(message));
        }
        controller.abort();
      }
    } finally {
      polling = false;
    }
  }, POLL_INTERVAL_MS);

  try {
    const input = await rl.question("\nTu: ", { signal: controller.signal });
    return { input, received };
  } catch (err: any) {
    if (err.name !== "AbortError") throw err;
    return { received };
  } finally {
    clearInterval(timer);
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
        "Non conosci la data odierna: per qualsiasi domanda su date (oggi, ieri, domani...) usa sempre il tool date. " +
        "Puoi delegare compiti in parallelo con agent_spawn: i messaggi dei sub-agent arrivano come messaggi " +
        "\"[messaggio da agent-N]\" e puoi rispondere con agent_send. " +
        "Quando hai completato il compito, rispondi all'utente in modo conciso.",
    },
  ];

  console.log(`Harness Ollama (${MODEL}) attivo in: ${WORKSPACE}`);

  while (true) {
    const { input, received } = await waitForInputOrAgents(rl);

    if (input !== undefined) {
      if (!input.trim()) continue;
      messages.push({ role: "user", content: input });
    }
    messages.push(...received);

    const { hitLimit } = await runSteps({
      context: { agentId: MAIN_AGENT_ID },
      messages,
      tools,
      rl,
      label: "Agente",
      beforeStep: async () => {
        for (const message of await drainMainInbox()) {
          console.log(`\n[${message.from} → ${message.to}] ${message.content}`);
          messages.push(toConversationMessage(message));
        }
      },
    });

    if (hitLimit) {
      console.log("\n[Harness] Raggiunto il limite massimo di step consecutivi.");
    }
  }
}

main();
