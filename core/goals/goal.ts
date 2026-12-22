// Copyright (c) 2026 the Perseva authors.
import type { WaitingOn } from "../turn/outcome.ts";

export type GoalStatus = "active" | "waiting" | "paused" | "completed" | "blocked" | "stopped" | "failed";
export type PauseReason = "person" | "budget" | "no-progress" | "restart" | "limit" | "governor" | "engine";
/** Exactly why a goal paused: what the person is told, in their language, by the host. */
export type PauseCode =
  | "person" | "turn-stopped" | "turns" | "time" | "no-progress" | "restart" | "limit"
  | "daily-budget" | "allowance" | "limit-cooldown" | "busy" | "start-failed" | "step-failed"
  /** The app itself stopped the step (a call that kept failing the same way, a connection being changed): `error` says why. */
  | "host-stopped";
export interface PauseWhy {
  code: PauseCode;
  turns?: number;
  /** The engine's own words for a failure, when it gave any. */
  error?: string;
}
const DEFAULT_WHY: Record<PauseReason, PauseCode> = {
  person: "person", budget: "time", "no-progress": "no-progress", restart: "restart", limit: "limit", governor: "daily-budget", engine: "step-failed",
};
/** `whole`: tried the way the person will use it. `parts`: pieces checked on their own. `none`: not checked. */
export type GoalCheck = "whole" | "parts" | "none";
export type ItemStatus = "open" | "doing" | "done" | "cancelled";

export interface GoalItem {
  id: string;
  text: string;
  status: ItemStatus;
  note?: string;
  parentId?: string;
}

export interface Goal {
  id: string;
  conversationId: string;
  botId: string;
  objective: string;
  doneWhen: string;
  items: GoalItem[];
  status: GoalStatus;
  pauseReason?: PauseReason;
  /** The pause in words for the bot. The person reads `pauseWhy`, worded by the host. */
  pauseDetail?: string;
  pauseWhy?: PauseWhy;
  waitingOn?: { kind: WaitingOn; ref: string };
  evidence?: string;
  /** How the finished work was checked, as the bot reported it. Absent on a goal finished before this was asked. */
  checked?: GoalCheck;
  /** Set once the bot has been asked to check work it called complete without checking. */
  askedToCheck?: true;
  blocker?: string;
  /** A blocker reported once and not yet confirmed by a second report. */
  pendingBlocker?: string;
  /** The goal's turn count when that blocker was first reported: the second report counts only from a later turn. */
  pendingBlockerTurn?: number;
  /** Turns since the goal opened or was last resumed. */
  turns: number;
  /** Turns over the goal's whole life, for the person; absent on a record written before it was counted. */
  turnsEver?: number;
  maxTurns: number;
  /** Continuation turns in a row that made no progress. */
  idleTurns: number;
  lastReplyDigest?: string;
  origin: "person" | "bot" | "routine";
  /** The run of a routine that this goal is, when a routine opened it: that run ends as the goal ends. */
  runId?: string;
  createdAt: number;
  updatedAt: number;
  /** When the current budget started: creation, or the last resume. */
  budgetStartedAt: number;
  finishedAt?: number;
}

export const MAX_ITEMS = 60;
export const ITEM_TEXT_MAX = 200;
export const OBJECTIVE_MAX = 600;
export const DEFAULT_MAX_TURNS = 60;

export const isFinished = (goal: Goal): boolean => goal.status === "completed" || goal.status === "blocked" || goal.status === "stopped" || goal.status === "failed";

export type GoalError =
  | "goal-active" | "no-goal" | "goal-finished" | "empty-objective" | "too-many-items" | "empty-item"
  | "unknown-item" | "unknown-parent" | "open-items" | "missing-evidence" | "missing-blocker" | "not-paused"
  | "missing-delivery" | "not-delivered" | "missing-check";

export type GoalResult =
  | { ok: true; goal: Goal; note?: string }
  | { ok: false; error: GoalError; message: string; goal?: Goal };

export interface Counts {
  total: number;
  done: number;
  open: number;
  doing: number;
  cancelled: number;
}

export function counts(goal: Goal): Counts {
  const by = (status: ItemStatus) => goal.items.filter((item) => item.status === status).length;
  const cancelled = by("cancelled");
  return { total: goal.items.length - cancelled, done: by("done"), open: by("open"), doing: by("doing"), cancelled };
}

const clip = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);
const fail = (error: GoalError, message: string, goal?: Goal): GoalResult => ({ ok: false, error, message, ...(goal ? { goal } : {}) });

export interface OpenInput {
  conversationId: string;
  botId: string;
  objective: string;
  doneWhen: string;
  items: readonly string[];
  origin: Goal["origin"];
  runId?: string;
  maxTurns?: number;
}

export function openGoal(existing: Goal | undefined, input: OpenInput, now: number, newId: () => string): GoalResult {
  if (existing && !isFinished(existing)) return fail("goal-active", "This conversation already has a goal. Edit its items, or finish it first.", existing);
  const objective = clip(input.objective, OBJECTIVE_MAX);
  if (!objective) return fail("empty-objective", "A goal needs an objective.");
  if (input.items.length > MAX_ITEMS) return fail("too-many-items", `A goal holds at most ${MAX_ITEMS} items.`);
  const texts = input.items.map((text) => clip(text, ITEM_TEXT_MAX));
  if (texts.some((text) => !text)) return fail("empty-item", "Every item needs text.");
  return {
    ok: true,
    goal: {
      id: newId(), conversationId: input.conversationId, botId: input.botId, objective, doneWhen: clip(input.doneWhen, OBJECTIVE_MAX),
      items: texts.map((text, index) => ({ id: String(index + 1), text, status: "open" })),
      status: "active", turns: 0, turnsEver: 0, maxTurns: input.maxTurns ?? DEFAULT_MAX_TURNS, idleTurns: 0,
      origin: input.origin, ...(input.runId ? { runId: input.runId } : {}), createdAt: now, updatedAt: now, budgetStartedAt: now,
    },
  };
}

export interface ItemEdits {
  add?: readonly { text: string; parentId?: string }[];
  update?: readonly { id: string; status?: ItemStatus; note?: string; text?: string }[];
  cancel?: readonly string[];
  /** What shows the goal is done, when it was opened without saying. */
  doneWhen?: string;
}

/** Item ids are short numbers within their goal, so they cost the model almost nothing to repeat. */
const nextItemId = (items: readonly GoalItem[]) => String(items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1);

export function editItems(goal: Goal, edits: ItemEdits, now: number): GoalResult {
  if (isFinished(goal)) return fail("goal-finished", "This goal is finished. Open a new one to continue.", goal);
  let items = goal.items.map((item) => ({ ...item }));
  const find = (id: string) => items.find((item) => item.id === id);

  for (const id of edits.cancel ?? []) {
    const item = find(id);
    if (!item) return fail("unknown-item", `No item ${id}.`, goal);
    item.status = "cancelled";
  }
  for (const change of edits.update ?? []) {
    const item = find(change.id);
    if (!item) return fail("unknown-item", `No item ${change.id}.`, goal);
    if (change.text !== undefined) {
      const text = clip(change.text, ITEM_TEXT_MAX);
      if (!text) return fail("empty-item", "Every item needs text.", goal);
      item.text = text;
    }
    if (change.note !== undefined) item.note = clip(change.note, ITEM_TEXT_MAX) || undefined;
    if (change.status === "doing") items = items.map((other) => (other.status === "doing" && other.id !== item.id ? { ...other, status: "open" as const } : other));
    if (change.status) find(change.id)!.status = change.status;
  }
  for (const added of edits.add ?? []) {
    const text = clip(added.text, ITEM_TEXT_MAX);
    if (!text) return fail("empty-item", "Every item needs text.", goal);
    if (added.parentId && !find(added.parentId)) return fail("unknown-parent", `No item ${added.parentId} to nest under.`, goal);
    items.push({ id: nextItemId(items), text, status: "open", ...(added.parentId ? { parentId: added.parentId } : {}) });
  }
  if (items.length > MAX_ITEMS) return fail("too-many-items", `A goal holds at most ${MAX_ITEMS} items.`, goal);
  const doneWhen = edits.doneWhen === undefined ? goal.doneWhen : clip(edits.doneWhen, OBJECTIVE_MAX) || goal.doneWhen;
  return { ok: true, goal: { ...goal, items, doneWhen, updatedAt: now } };
}

const sameBlocker = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Turns over the goal's whole life. A finishing call adds the turn it was made in, which never settles as a goal turn. */
export const lifeTurns = (goal: Goal): number => goal.turnsEver ?? goal.turns;

export type FinishInput = { outcome: "completed"; evidence: string; /** The person has what they asked for. Work done towards it is not it. */ delivered?: boolean; checked?: GoalCheck } | { outcome: "blocked"; blocker: string };

export function finishGoal(goal: Goal, input: FinishInput, now: number): GoalResult {
  if (isFinished(goal)) return fail("goal-finished", "This goal is already finished.", goal);
  if (input.outcome === "completed") {
    const left = goal.items.filter((item) => item.status === "open" || item.status === "doing");
    if (left.length) return fail("open-items", `Not complete: ${left.length} item(s) are still open: ${left.slice(0, 5).map((item) => item.text).join("; ")}. Finish or cancel them first.`, goal);
    if (!goal.items.some((item) => item.status === "done")) return fail("open-items", "Nothing is marked done. List what the goal needed as items with goal_items and mark each done as you do it; then finish.", goal);
    const evidence = clip(input.evidence, OBJECTIVE_MAX);
    if (!evidence) return fail("missing-evidence", "Say what shows the goal is done.", goal);
    if (input.delivered === undefined) return fail("missing-delivery", "Say whether the person has what they asked for: delivered is true or false. Work done towards it does not count, and passing checks does not either.", goal);
    if (!input.delivered) return fail("not-delivered", `Not complete: the person does not have ${goal.doneWhen ? `"${goal.doneWhen}"` : "what they asked for"} yet. Keep going until they do, or finish as blocked with the exact blocker.`, goal);
    if (!input.checked) return fail("missing-check", "Say how you checked it: checked is whole (tried the way the person will use it), parts (pieces checked on their own) or none.", goal);
    // Unchecked work may be all there is to give, so it is accepted the second time it is offered, and the card says so.
    if (input.checked === "none" && !goal.askedToCheck) return { ok: true, goal: { ...goal, askedToCheck: true, updatedAt: now }, note: "Not accepted yet: you have not checked it. Try it the way the person will use it. If it cannot be checked from here, finish again with checked none and say in evidence why not." };
    const done: Goal = { ...goal, status: "completed", evidence, checked: input.checked, turnsEver: lifeTurns(goal) + 1, updatedAt: now, finishedAt: now };
    delete done.askedToCheck;
    delete done.waitingOn;
    delete done.pendingBlocker;
    delete done.pendingBlockerTurn;
    return { ok: true, goal: done };
  }
  const blocker = clip(input.blocker, OBJECTIVE_MAX);
  if (!blocker) return fail("missing-blocker", "Name the exact blocker.", goal);
  const again = goal.pendingBlocker !== undefined && sameBlocker(goal.pendingBlocker, blocker);
  // Said twice in one turn is said once: the other route has to be tried in between.
  if (again && lifeTurns(goal) > (goal.pendingBlockerTurn ?? -1)) {
    const blocked: Goal = { ...goal, status: "blocked", blocker, turnsEver: lifeTurns(goal) + 1, updatedAt: now, finishedAt: now };
    delete blocked.pendingBlocker;
    delete blocked.pendingBlockerTurn;
    delete blocked.waitingOn;
    return { ok: true, goal: blocked };
  }
  return {
    ok: true,
    goal: { ...goal, pendingBlocker: blocker, pendingBlockerTurn: again ? goal.pendingBlockerTurn ?? lifeTurns(goal) : lifeTurns(goal), updatedAt: now },
    note: again ? "Not accepted yet: you reported this in the same turn. Try one other route first, then report it again." : "Not accepted yet. Try one other route. If it still stands, report the same blocker again.",
  };
}

export function pauseGoal(goal: Goal, reason: PauseReason, detail: string, now: number, why: PauseWhy = { code: DEFAULT_WHY[reason] }): GoalResult {
  if (isFinished(goal)) return fail("goal-finished", "This goal is finished.", goal);
  return { ok: true, goal: { ...goal, status: "paused", pauseReason: reason, pauseDetail: detail, pauseWhy: why, updatedAt: now } };
}

/** Resuming grants a fresh budget. */
export function resumeGoal(goal: Goal, now: number): GoalResult {
  if (goal.status !== "paused") return fail("not-paused", "Only a paused goal can be resumed.", goal);
  const resumed: Goal = { ...goal, status: goal.waitingOn ? "waiting" : "active", turns: 0, idleTurns: 0, updatedAt: now, budgetStartedAt: now };
  delete resumed.pauseReason;
  delete resumed.pauseDetail;
  delete resumed.pauseWhy;
  return { ok: true, goal: resumed };
}

export function stopGoal(goal: Goal, now: number): GoalResult {
  if (isFinished(goal)) return fail("goal-finished", "This goal is finished.", goal);
  const stopped: Goal = { ...goal, status: "stopped", updatedAt: now, finishedAt: now };
  delete stopped.waitingOn;
  return { ok: true, goal: stopped };
}

export function setWaiting(goal: Goal, waitingOn: Goal["waitingOn"], now: number): Goal {
  if (isFinished(goal) || goal.status === "paused") return waitingOn ? { ...goal, waitingOn, updatedAt: now } : withoutWait(goal, now);
  return waitingOn ? { ...goal, status: "waiting", waitingOn, updatedAt: now } : { ...withoutWait(goal, now), status: "active" };
}

function withoutWait(goal: Goal, now: number): Goal {
  const next = { ...goal, updatedAt: now };
  delete next.waitingOn;
  return next;
}
