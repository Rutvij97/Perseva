// Copyright (c) 2026 the Perseva authors.
import { counts, isFinished, lifeTurns, type Goal, type PauseReason, type PauseWhy } from "./goal.ts";

export const NO_PROGRESS_TURNS = 3;
export const DEFAULT_WALL_CLOCK_MS = 6 * 60 * 60_000;
const PART_MAX_CHARS = 1_500;
const PART_MAX_LINES = 20;

/** What the host saw in the turn that just settled. No reply text is interpreted. */
export interface TurnFacts {
  toolCalls: number;
  /** A digest of the reply, to notice the same reply twice. */
  replyDigest: string;
  /** The goal's items changed during the turn. */
  itemsChanged: boolean;
  /** The turn was started by the host to continue the goal, not by the person. */
  continuation: boolean;
}

export type NextStep =
  | { action: "continue"; goal: Goal; text: string }
  | { action: "pause"; goal: Goal; reason: PauseReason; detail: string; why: PauseWhy }
  | { action: "none"; goal: Goal; why: "no-goal" | "finished" | "paused" | "waiting" };

const nextItem = (goal: Goal) => goal.items.find((item) => item.status === "doing") ?? goal.items.find((item) => item.status === "open");

export function continuationText(goal: Goal): string {
  const { total, done } = counts(goal);
  const next = nextItem(goal);
  const progress = total ? `Done ${done} of ${total}.` : "No items yet: list them with goal_items.";
  const step = next ? ` Next: ${next.text}.` : total ? " Every item is done or cancelled: finish the goal with goal_finish, or add what is missing." : "";
  return `Goal continues. ${progress}${step} Keep going until every item is done or you have a real blocker.`;
}

function noteTurn(goal: Goal, facts: TurnFacts, now: number): Goal {
  const sameReply = goal.lastReplyDigest !== undefined && goal.lastReplyDigest === facts.replyDigest;
  // An item the host itself saw change is progress, whether or not the engine reported the call that changed it:
  // not every engine shows its calls to a tool server as steps. Otherwise a step must have done something and said
  // something new.
  const progressed = facts.itemsChanged || (facts.toolCalls > 0 && !sameReply);
  const idleTurns = !facts.continuation || progressed ? 0 : goal.idleTurns + 1;
  return { ...goal, turns: goal.turns + 1, turnsEver: lifeTurns(goal) + 1, idleTurns, lastReplyDigest: facts.replyDigest, updatedAt: now };
}

export interface LoopLimits {
  wallClockMs?: number;
}

/** After a turn settles: continue the goal, pause it with a reason, or leave it. */
export function afterTurn(current: Goal | undefined, facts: TurnFacts, now: number, limits: LoopLimits = {}): NextStep | { action: "none"; goal: undefined; why: "no-goal" } {
  if (!current) return { action: "none", goal: undefined, why: "no-goal" };
  if (isFinished(current)) return { action: "none", goal: current, why: "finished" };
  if (current.status === "paused") return { action: "none", goal: current, why: "paused" };
  const goal = noteTurn(current, facts, now);
  if (goal.status === "waiting" || goal.waitingOn) return { action: "none", goal, why: "waiting" };
  if (goal.idleTurns >= NO_PROGRESS_TURNS) {
    return { action: "pause", goal, reason: "no-progress", detail: `No progress in ${NO_PROGRESS_TURNS} turns. Resume with more direction.`, why: { code: "no-progress", turns: NO_PROGRESS_TURNS } };
  }
  if (goal.turns >= goal.maxTurns) {
    return { action: "pause", goal, reason: "budget", detail: `Reached the ${goal.maxTurns}-turn budget. Resume to grant another.`, why: { code: "turns", turns: goal.maxTurns } };
  }
  if (now - goal.budgetStartedAt >= (limits.wallClockMs ?? DEFAULT_WALL_CLOCK_MS)) {
    return { action: "pause", goal, reason: "budget", detail: "Reached the time budget. Resume to grant another.", why: { code: "time" } };
  }
  return { action: "continue", goal, text: continuationText(goal) };
}

/** The open goal as every turn carries it: objective, counts and what is left, never what is done. */
export function goalPart(goal: Goal | undefined): string {
  if (!goal || isFinished(goal)) return "";
  const { total, done } = counts(goal);
  const head = [
    `Objective: ${goal.objective}`,
    ...(goal.doneWhen ? [`Done when: ${goal.doneWhen}`] : []),
    `Progress: ${done} of ${total} done.${goal.status === "paused" ? ` Paused: ${goal.pauseDetail ?? goal.pauseReason}.` : ""}`,
    ...(goal.waitingOn ? [`Waiting on: ${goal.waitingOn.kind}.`] : []),
  ];
  if (total === 0) head.push(`${goal.origin === "person" ? "The person asked for this as a goal. " : ""}No items yet: write the task list with goal_items${goal.doneWhen ? "" : ", and say what shows it is done (done_when)"}, before any other work.`);
  const left = goal.items.filter((item) => item.status === "open" || item.status === "doing");
  const lines: string[] = [];
  let used = head.join("\n").length;
  for (const item of left) {
    const line = `- ${item.status === "doing" ? "[doing] " : ""}${item.text} (${item.id})`;
    if (lines.length >= PART_MAX_LINES || used + line.length + 1 > PART_MAX_CHARS - 40) break;
    lines.push(line);
    used += line.length + 1;
  }
  const more = left.length - lines.length;
  return [...head, ...lines, ...(more > 0 ? [`+${more} more; call goal_read.`] : [])].join("\n");
}
