import { Conversation, ScheduledRun, conversations, runIn } from "../conversation.js";
import { effective } from "../agents/model.js";
import { closeConversation, openConversation } from "../lifecycle.js";
import { WORKSPACE } from "../tools/files/paths.js";
import { pushWebInput } from "../ui/inbox.js";
import { isIdle, isWorkDone } from "./run-state.js";
import { Outcome, Schedule, schedules } from "./store.js";

const TICK_MS = 1000;

type Result = { outcome: Outcome; text: string; session?: string };
type LiveRun = { id: string; n: number; session?: string; conversation?: Conversation; state?: ScheduledRun; result?: Result };
const liveRuns = new Set<LiveRun>();

const reusableTab = (schedule: Schedule): Conversation | undefined =>
  schedule.reuseTab ? [...conversations.values()].find((c) => c.scheduleId === schedule.id) : undefined;

function openTab({ model, effort, tier }: Pick<Schedule, "model" | "effort" | "tier">): Conversation {
  const conversation = openConversation(undefined, [], { model, effort });
  conversation.chosenTier = tier;
  return conversation;
}

async function fire(schedule: Schedule): Promise<void> {
  const { id, prompt, autoDestroy } = schedule;
  const run: LiveRun = { id, n: schedule.run!.n };
  liveRuns.add(run);
  try {
    const conversation = reusableTab(schedule) ?? openTab(schedule);
    if (schedule.reuseTab) conversation.scheduleId = id;
    runIn(conversation, () => pushWebInput(prompt));
    const state: ScheduledRun = { autoDestroy, started: false, delivered: false, complete: false, text: "" };
    conversation.scheduled = state;
    Object.assign(run, { conversation, state, session: conversation.sessionId });
  } catch (err: any) {
    run.result = { outcome: "error", text: err.message };
    return;
  }
  await schedules.attachSession(id, run.n, run.session!);
}

// The result is fixed only once: if the write fails, the next tick retries with the same one.
function resultOf({ conversation, state, session }: LiveRun): Result | undefined {
  if (!conversation || !state) return undefined;
  const abandoned = conversation.closed || conversation.scheduled !== state;
  if (!abandoned && !isWorkDone(conversation, state)) return undefined;
  return { outcome: abandoned && !state.complete ? "stopped" : state.outcome!, text: state.text, session };
}

async function settle(run: LiveRun): Promise<void> {
  run.result ??= resultOf(run);
  if (!run.result) return;
  await schedules.finish(run.id, run.n, run.result);
  liveRuns.delete(run);

  const { conversation, state } = run;
  if (!conversation || !state || conversation.scheduled !== state) return;
  conversation.scheduled = undefined;
  if (!state.autoDestroy || conversation.closed) return;
  if (conversations.size === 1) openTab({ ...effective(conversation), tier: conversation.chosenTier });
  closeConversation(conversation);
}

function holdReusableTabs(): void {
  const open = new Set([...conversations.values()].map((c) => c.scheduleId).filter((id) => id !== undefined));
  if (!open.size) return;
  for (const { id } of schedules.list()) if (open.has(id)) schedules.holdTab(id);
}

async function tick(report: (err: any) => void): Promise<void> {
  for (const run of [...liveRuns]) await settle(run).catch(report);
  holdReusableTabs();
  const isTabBusy = (schedule: Schedule) => {
    const tab = reusableTab(schedule);
    return tab !== undefined && !isIdle(tab);
  };
  for (const schedule of await schedules.claimDue(WORKSPACE, isTabBusy)) await fire(schedule).catch(report);
}

// A single timer that checks the saved times: setTimeout cannot handle waits beyond 24 days.
export function startScheduler(): void {
  let ticking = false;
  let lastError = "";
  setInterval(async () => {
    if (ticking) return;
    ticking = true;
    let error = "";
    const report = (err: any) => {
      error = err.message;
      if (error !== lastError) console.error(`Schedule: ${error}`);
    };
    await tick(report).catch(report);
    lastError = error;
    ticking = false;
  }, TICK_MS);
}
