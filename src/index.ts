#!/usr/bin/env node
import type { Message } from "./providers/types.js";
import { runSteps } from "./agents/run-steps.js";
import { runCommand, skillRequest } from "./commands/index.js";
import { listCatalog, modelIssue } from "./agents/catalog.js";
import { emit } from "./agents/activity.js";
import { effective } from "./agents/model.js";
import { MAIN_AGENT_ID, POLL_INTERVAL_MS } from "./agents/constants.js";
import { toConversationMessage } from "./agents/mailbox.js";
import { drainMainInbox } from "./agents/registry.js";
import { resetExchanges } from "./agents/peers.js";
import { Conversation, SYSTEM_PROMPT, runIn } from "./conversation.js";
import { withMentions } from "./mentions.js";
import { loadConfig } from "./config.js";
import { stateChanged } from "./hub.js";
import { openConversation, setRunner } from "./lifecycle.js";
import { noteDelivery, noteInput, noteTurnEnd } from "./schedules/run-state.js";
import { startScheduler } from "./schedules/runner.js";
import type { Outcome } from "./schedules/store.js";
import { mcpTools } from "./mcp/default.js";
import tools from './tools/index.js';
import { openBrowser } from "./open-browser.js";
import { startUi } from "./ui/server.js";
import { USER_DIR, ensureUserDir } from "./user-dir.js";

const WORKSPACE = process.cwd();

// Waits for a message typed in the web page or a message from a sub-agent, whichever comes first.
function waitForInputOrAgents(conversation: Conversation): Promise<{ input?: string; received: Message[] }> {
  const queued = conversation.webInputs.shift();
  if (queued !== undefined || conversation.backlog.length || conversation.closed) {
    return Promise.resolve({ input: queued, received: conversation.backlog.splice(0) });
  }

  return new Promise((resolve) => {
    let polling = false;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearInterval(timer);
      conversation.wake = null;
      resolve({ input: conversation.webInputs.shift(), received: conversation.backlog.splice(0) });
    };

    const timer = setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const { sessionId } = conversation;
        const messages = await readAgentMessages(conversation);
        if (sessionId === conversation.sessionId) conversation.backlog.push(...messages);
        if (conversation.backlog.length) finish();
      } finally {
        polling = false;
      }
    }, POLL_INTERVAL_MS);

    conversation.wake = finish;
  });
}

// The session remembers the last turn's model and effort, to restore them with /session.
function recordConfig(conversation: Conversation): void {
  const { model, effort } = effective(conversation);
  const config = { model, effort: effort ?? null };
  const key = JSON.stringify(config);
  if (key === conversation.recordedConfig) return;
  conversation.recordedConfig = key;
  emit(MAIN_AGENT_ID, "config", "", undefined, undefined, config);
}

async function readAgentMessages(conversation: Conversation): Promise<Message[]> {
  const messages = await drainMainInbox();
  noteDelivery(conversation, messages);
  return messages.map(toConversationMessage);
}

// A tab's loop: each conversation has one, and everything started from here (emit, agents, approvals) belongs to it.
async function runLoop(conversation: Conversation): Promise<void> {
  await runIn(conversation, async () => {
    while (!conversation.closed) {
      const { input, received } = await waitForInputOrAgents(conversation);
      if (conversation.closed) break;
      if (input === undefined && !received.length) continue;

      if (input !== undefined) {
        emit(MAIN_AGENT_ID, "user", input, undefined, "web");
        if (input.startsWith("/")) conversation.backlog.unshift(...received);
        conversation.inCommand = true;
        const asSkill = skillRequest(input, USER_DIR, WORKSPACE);
        const commandOutput = asSkill ? null : await runCommand(input, { conversation });
        conversation.inCommand = false;
        if (commandOutput !== null) {
          emit(MAIN_AGENT_ID, "command", commandOutput);
          continue;
        }
        noteInput(conversation);
        resetExchanges(conversation.tabId); // the user is back: exchanges with other sessions start over
        conversation.messages.push(...conversation.notes.splice(0));
        if (!conversation.title) conversation.setTitleFrom(input);
        conversation.messages.push({ role: "user", content: asSkill ?? withMentions(input, WORKSPACE) });
      }
      conversation.messages.push(...received);

      const turn = new AbortController();
      const agentsBefore = new Set(conversation.agents.keys());
      let ended: [Outcome, string] = ["stopped", ""];
      conversation.turn = turn;
      conversation.turnError = null;
      recordConfig(conversation);
      try {
        const { hitLimit, finalText, stalled } = await runSteps({
          context: { agentId: MAIN_AGENT_ID },
          messages: conversation.messages,
          systemPrompt: SYSTEM_PROMPT,
          tools: () => ({ ...tools, ...mcpTools() }),
          signal: AbortSignal.any([conversation.controller.signal, turn.signal]),
          beforeStep: async () => {
            conversation.messages.push(...conversation.notes.splice(0), ...conversation.backlog.splice(0));
            conversation.messages.push(...(await readAgentMessages(conversation)));
          },
        });
        ended = [turn.signal.aborted ? "stopped" : hitLimit || stalled === "repeat" || stalled === "loop" ? "limit" : "ok", finalText];
        if (turn.signal.aborted) emit(MAIN_AGENT_ID, "command", "Turn stopped.");
        if (hitLimit) emit(MAIN_AGENT_ID, "command", "Reached the maximum number of consecutive steps.");
        if (stalled === "waiting") emit(MAIN_AGENT_ID, "command", "Waiting for the sub-agents: the turn ended and starts again when one answers.");
        if (stalled === "loop") emit(MAIN_AGENT_ID, "command", "The model's reasoning kept going round in circles: the turn was stopped. Write again to continue.");
        if (stalled === "repeat") emit(MAIN_AGENT_ID, "command", "The model kept repeating the same step: the turn was stopped. Write again to continue.");
      } catch (err: any) {
        ended = ["error", err.message];
        conversation.turnError = err.message;
        emit(MAIN_AGENT_ID, "command", `Error: ${err.message}`);
      } finally {
        conversation.turn = null;
        noteTurnEnd(conversation, agentsBefore, ...ended);
        stateChanged();
      }
    }
  });
}

async function main() {
  ensureUserDir();
  setRunner(runLoop);
  openConversation();
  const { url: uiUrl } = await startUi();
  startScheduler();
  const medium = loadConfig().models.medium?.model;
  if (!medium) console.warn("No model is set up yet: open the page to choose one for the medium tier.");
  else {
    const issue = modelIssue(await listCatalog(), medium);
    if (issue) console.warn(`Warning: the medium tier model ${medium} is not usable (${issue}). Change it from the page or with /model.`);
  }
  console.log(`MIKROBO${medium ? ` (${medium})` : ""} running in: ${WORKSPACE}`);
  console.log(`Open in your browser: ${uiUrl}`);
  openBrowser(uiUrl);
}

main();
