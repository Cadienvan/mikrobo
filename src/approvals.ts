import * as readline from "node:readline/promises";
import { emit } from "./agents/activity.js";

export type Answer = "yes" | "no" | "always";

export type ApprovalRequest = {
  agentId: string;
  title: string;
  detail?: string;
  allowAlways: boolean;
};

type Pending = { request: ApprovalRequest; resolve: (answer: Answer) => void };

const queue: Pending[] = [];
let terminal: readline.Interface | null = null;
let inputActive = false;
let running: Promise<void> | null = null;

export function bindTerminal(rl: readline.Interface): void {
  terminal = rl;
}

// Mentre l'utente scrive al prompt "Tu:" i tasti non vanno dirottati: le richieste restano in coda
// finché il loop principale non libera il terminale.
export function setInputActive(active: boolean): void {
  inputActive = active;
  if (!active) pump();
}

export function hasPending(): boolean {
  return queue.length > 0;
}

export async function settled(): Promise<void> {
  while (running) await running;
}

export function requestApproval(request: ApprovalRequest): Promise<Answer> {
  return new Promise((resolve) => {
    queue.push({ request, resolve });
    emit(request.agentId, "approval", `richiede conferma: ${request.title}`);
    pump();
  });
}

function pump(): void {
  if (running || inputActive || !queue.length) return;
  running = drain().finally(() => {
    running = null;
  });
}

async function drain(): Promise<void> {
  while (queue.length && !inputActive) {
    const { request, resolve } = queue.shift()!;
    const answer = await ask(request);
    emit(request.agentId, "approval", answer === "no" ? "rifiutato" : answer === "always" ? "approvato (sempre)" : "approvato");
    resolve(answer);
  }
}

// Legge un solo tasto: si staccano temporaneamente i listener di readline così il tasto non finisce nella sua riga.
function readKey(allowAlways: boolean): Promise<Answer> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const saved = stdin.listeners("keypress") as ((...args: any[]) => void)[];
    stdin.removeAllListeners("keypress");

    const finish = (answer: Answer, echo: string) => {
      stdin.removeListener("keypress", onKey);
      for (const listener of saved) stdin.on("keypress", listener);
      process.stdout.write(`${echo}\n`);
      resolve(answer);
    };
    const onKey = (str: string | undefined, key: { name?: string; ctrl?: boolean } | undefined) => {
      if (key?.ctrl && key.name === "c") return finish("no", "n");
      const char = (str ?? "").toLowerCase();
      if (char === "y") return finish("yes", "y");
      if (char === "n") return finish("no", "n");
      if (char === "a" && allowAlways) return finish("always", "a");
    };
    stdin.on("keypress", onKey);
  });
}

async function ask({ agentId, title, detail, allowAlways }: ApprovalRequest): Promise<Answer> {
  const options = allowAlways ? "[y] sì  [n] no  [a] sì, sempre (sessione)" : "[y] sì  [n] no";
  console.log(`\n⚠  ${agentId} chiede di ${title}`);
  if (detail) console.log(`   ${detail}`);

  const rl = terminal;
  if (rl?.terminal) {
    process.stdout.write(`   Approvi? ${options} `);
    return readKey(allowAlways);
  }

  const reply = ((await rl?.question(`   Approvi? ${options} `)) ?? "n").trim().toLowerCase();
  if (reply === "a" && allowAlways) return "always";
  return reply === "y" ? "yes" : "no";
}
