import type { ServerTextParams } from "./server-text.ts";
/** Durable progress receipt for one goal-driven channel run. */
export type GroupGoalRunStatus =
  | "working"
  | "completed"
  | "needs-input"
  | "blocked"
  | "limit-reached"
  /** The operator (or a guard) parked the run. */
  | "paused"
  | "stopped"
  | "failed";

/** A goal's task list, written by the bot. A client that does not know it shows the card as before. */
export interface GoalRunList {
  goalId: string;
  done: number;
  total: number;
  items: { id: string; text: string; status: "open" | "doing" | "done" | "cancelled"; note?: string }[];
  doneWhen?: string;
  evidence?: string;
  /** How the bot checked its finished work: the way the person will use it, in parts, or not at all. */
  checked?: "whole" | "parts" | "none";
  /** What the person may do with the goal now. */
  can: { pause: boolean; resume: boolean; stop: boolean };
}

export interface GroupGoalRunCardData {
  runId: string;
  goal: string;
  status: GroupGoalRunStatus;
  coordinatorBotId: string;
  coordinatorName: string;
  turnCount: number;
  maxTurns: number;
  detail?: string;
  /** Fixed detail words, used only while they reconstruct the stored English. */
  detailCode?: string;
  detailParams?: ServerTextParams;
  startedAt: number;
  finishedAt?: number;
  list?: GoalRunList;
}
