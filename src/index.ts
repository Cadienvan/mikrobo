import ollama, { Message, Tool } from "ollama";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import * as readline from "node:readline/promises";
import tools from './tools/index.js';

const execAsync = promisify(exec);
const MODEL = process.env.OLLAMA_MODEL || "gemma4:e2b-mlx"; // Cambia in base alla tua RAM
const WORKSPACE = process.cwd();
const MAX_OUTPUT_CHARS = 6000;

async function runTool(
  name: string,
  args: Record<string, any>,
  rl: readline.Interface
): Promise<string> {
  if (tools.hasOwnProperty(name)) {
    return await tools[name].exec(args, rl);
  }
  
  throw new Error(`Tool sconosciuto: ${name}`);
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
        "Quando hai completato il compito, rispondi all'utente in modo conciso.",
    },
  ];

  console.log(`Harness Ollama (${MODEL}) attivo in: ${WORKSPACE}`);

  while (true) {
    const input = await rl.question("\nTu: ");
    if (!input.trim()) continue;

    messages.push({ role: "user", content: input });

    // Guardia anti-loop infinito (i modelli piccoli a volte si incantano)
    let steps = 0;
    const MAX_STEPS = 12;

    while (steps < MAX_STEPS) {
      steps++;

      const response = await ollama.chat({
        model: MODEL,
        messages,
        tools: Object.values(tools),
        options: {
          num_ctx: 32768, // Fondamentale per non troncare i file letti!
          temperature: 0.1, // Bassa temperatura = tool call molto più precise
        },
      });

      // Aggiungiamo sempre la risposta dell'assistente alla cronologia
      messages.push(response.message);

      if (response.message.content) {
        console.log(`\nAgente: ${response.message.content}`);
      }

      const toolCalls = response.message.tool_calls;
      if (!toolCalls || toolCalls.length === 0) {
        break; // Nessun tool richiesto: turno completato
      }

      for (const call of toolCalls) {
        const { name, arguments: args } = call.function;
        console.log(`  → Tool: ${name}(${JSON.stringify(args)})`);

        try {
          const result = await runTool(name, args, rl);
          messages.push({ role: "tool", content: result });
        } catch (err: any) {
          // Restituiamo l'errore come risultato del tool così il modello può correggersi
          messages.push({
            role: "tool",
            content: `ERRORE nell'esecuzione di ${name}: ${err.stderr || err.message}`,
          });
        }
      }
    }

    if (steps >= MAX_STEPS) {
      console.log("\n[Harness] Raggiunto il limite massimo di step consecutivi.");
    }
  }
}

main();