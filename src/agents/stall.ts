// A turn that goes round in circles: the same step again and again, or an agent that only waits by polling.
export type Stall = "repeat" | "waiting" | "loop"; // loop: the reasoning itself went round in circles
export type StepRecord = { text: string; calls: { name: string; arguments: unknown }[] };

export const REPEAT_LIMIT = 3; // identical steps in a row
export const WAIT_LIMIT = 3; // steps in a row that only wait
const WAITING_TOOLS = new Set(["sleep", "agent_list"]);

const signature = (step: StepRecord): string => JSON.stringify([step.text.trim(), step.calls.map((c) => [c.name, c.arguments])]);
const onlyWaits = (step: StepRecord): boolean => step.calls.length > 0 && step.calls.every((c) => WAITING_TOOLS.has(c.name));

// The main agent can wait for real: ending the turn is enough, because it starts again as soon as a sub-agent writes.
// Polling with sleep or agent_list gains nothing and burns the step limit. Any agent can also repeat itself.
export function stallOf(steps: StepRecord[], canEndToWait: boolean): Stall | undefined {
  const waits = steps.slice(-WAIT_LIMIT);
  if (canEndToWait && waits.length === WAIT_LIMIT && waits.every(onlyWaits)) return "waiting";
  const same = steps.slice(-REPEAT_LIMIT);
  if (same.length === REPEAT_LIMIT && same.every((s) => signature(s) === signature(same[0]))) return "repeat";
  return undefined;
}
