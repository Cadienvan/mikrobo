import { emit } from "./agents/activity.js";
import { MAIN_AGENT_ID } from "./agents/constants.js";
import { Conversation, current } from "./conversation.js";
import { stateChanged } from "./hub.js";

export type QuestionContent = { text: string; recommended: string; reason?: string; options: string[] };

// "auto": the user chose to accept that agent's recommended answers until the end of the turn.
export type Reply = { text: string; via: "user" | "recommended" | "auto" };

export type Question = QuestionContent & { id: number; agentId: string; resolve: (reply: Reply) => void };

let nextId = 1;

export const openQuestions = (conversation: Conversation) =>
  conversation.questions.map(({ id, agentId, text, recommended, reason, options }) => ({
    id,
    agent: agentId,
    text,
    recommended,
    reason,
    options,
  }));

// What main learns about an answer given to a sub-agent: it may be useful to the others too.
export const answerNote = (agentId: string, question: string, answer: string): string =>
  `[the user answered a question from ${agentId}] Question: ${question}\nAnswer: ${answer}`;

function recordAnswer(conversation: Conversation, agentId: string, question: string, { text, via }: Reply): void {
  emit(agentId, "answer", text, undefined, "web", { question, via });
  if (agentId !== MAIN_AGENT_ID) conversation.notes.push({ role: "user", content: answerNote(agentId, question, text) });
}

// Closes itself when the asker is stopped: no stopping point needs to take care of it.
export function askQuestion(agentId: string, content: QuestionContent, signal: AbortSignal): Promise<Reply> {
  const conversation = current();
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    if (conversation.autoAnswer.has(agentId)) {
      const reply: Reply = { text: content.recommended, via: "auto" };
      recordAnswer(conversation, agentId, content.text, reply);
      return resolve(reply);
    }

    const close = () => {
      signal.removeEventListener("abort", onAbort);
      conversation.questions = conversation.questions.filter((q) => q !== question);
      stateChanged();
    };
    const onAbort = () => {
      close();
      reject(signal.reason);
    };
    const question: Question = {
      ...content,
      id: nextId++,
      agentId,
      resolve: (reply) => {
        close();
        resolve(reply);
      },
    };
    signal.addEventListener("abort", onAbort, { once: true });
    conversation.questions.push(question);
    stateChanged();
  });
}

// Without text the recommended answer is accepted; with restOfTurn also for the same agent's next questions in this turn.
export function answerQuestion(id: number, text?: string, restOfTurn = false): boolean {
  const conversation = current();
  const question = conversation.questions.find((q) => q.id === id);
  if (!question) return false;
  const reply: Reply = text === undefined ? { text: question.recommended, via: "recommended" } : { text, via: "user" };
  if (restOfTurn) conversation.autoAnswer.add(question.agentId);
  recordAnswer(conversation, question.agentId, question.text, reply);
  question.resolve(reply);
  return true;
}
