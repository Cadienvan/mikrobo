import * as readline from "node:readline/promises";
import { emit } from "./agents/activity.js";

export type Answer = "yes" | "no" | "always";

export type ApprovalRequest = {
  agentId: string;
  title: string;
  detail?: string;
  allowAlways: boolean;
};

type Pending = {
  id: number;
  request: ApprovalRequest;
  resolve: (answer: Answer) => void;
  dismiss: AbortController;
};

export type PendingView = { id: number; agent: string; title: string; detail?: string; allowAlways: boolean };

// Richieste non ancora risolte, in ordine: la prima può essere sul terminale, tutte sono visibili e risolvibili dal web.
const pending: Pending[] = [];
let nextId = 1;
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
  return pending.length > 0;
}

export function pendingApprovals(): PendingView[] {
  return pending.map(({ id, request }) => ({
    id,
    agent: request.agentId,
    title: request.title,
    detail: request.detail,
    allowAlways: request.allowAlways,
  }));
}

export async function settled(): Promise<void> {
  while (running) await running;
}

export function requestApproval(request: ApprovalRequest): Promise<Answer> {
  return new Promise((resolve) => {
    pending.push({ id: nextId++, request, resolve, dismiss: new AbortController() });
    emit(request.agentId, "approval", `richiede conferma: ${request.title}`);
    pump();
  });
}

export function answerFromWeb(id: number, answer: Answer): boolean {
  const item = pending.find((p) => p.id === id);
  if (!item || (answer === "always" && !item.request.allowAlways)) return false;
  finish(item, answer, "dal web");
  return true;
}

function finish(item: Pending, answer: Answer, via: string): void {
  const index = pending.indexOf(item);
  if (index < 0) return;
  pending.splice(index, 1);
  item.dismiss.abort();
  const label = answer === "no" ? "rifiutato" : answer === "always" ? "approvato (sempre)" : "approvato";
  emit(item.request.agentId, "approval", `${label} ${via}`);
  item.resolve(answer);
}

function pump(): void {
  if (running || inputActive || !pending.length) return;
  running = drain().finally(() => {
    running = null;
  });
}

async function drain(): Promise<void> {
  while (pending.length && !inputActive) {
    const item = pending[0];
    const answer = await ask(item.request, item.dismiss.signal);
    if (answer !== null) finish(item, answer, "dal terminale");
  }
}

// Legge un solo tasto: si staccano temporaneamente i listener di readline così il tasto non finisce nella sua riga.
// Restituisce null se la richiesta è stata risolta altrove (la pagina web).
function readKey(allowAlways: boolean, signal: AbortSignal): Promise<Answer | null> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const saved = stdin.listeners("keypress") as ((...args: any[]) => void)[];
    stdin.removeAllListeners("keypress");

    const restore = () => {
      stdin.removeListener("keypress", onKey);
      signal.removeEventListener("abort", onAbort);
      for (const listener of saved) stdin.on("keypress", listener);
    };
    const finishKey = (answer: Answer, echo: string) => {
      restore();
      process.stdout.write(`${echo}\n`);
      resolve(answer);
    };
    const onAbort = () => {
      restore();
      process.stdout.write("(risposto dal web)\n");
      resolve(null);
    };
    const onKey = (str: string | undefined, key: { name?: string; ctrl?: boolean } | undefined) => {
      if (key?.ctrl && key.name === "c") return finishKey("no", "n");
      const char = (str ?? "").toLowerCase();
      if (char === "y") return finishKey("yes", "y");
      if (char === "n") return finishKey("no", "n");
      if (char === "a" && allowAlways) return finishKey("always", "a");
    };
    stdin.on("keypress", onKey);
    signal.addEventListener("abort", onAbort);
  });
}

async function ask({ agentId, title, detail, allowAlways }: ApprovalRequest, signal: AbortSignal): Promise<Answer | null> {
  const options = allowAlways ? "[y] sì  [n] no  [a] sì, sempre (sessione)" : "[y] sì  [n] no";
  console.log(`\n⚠  ${agentId} chiede di ${title}`);
  if (detail) console.log(`   ${detail.split("\n").join("\n   ")}`);

  const rl = terminal;
  if (rl?.terminal) {
    process.stdout.write(`   Approvi? ${options} `);
    return readKey(allowAlways, signal);
  }

  try {
    const reply = ((await rl?.question(`   Approvi? ${options} `, { signal })) ?? "n").trim().toLowerCase();
    if (reply === "a" && allowAlways) return "always";
    return reply === "y" ? "yes" : "no";
  } catch (err: any) {
    if (err.name === "AbortError") return null;
    throw err;
  }
}
