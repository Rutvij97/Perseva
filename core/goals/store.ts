// Copyright (c) 2026 the Perseva authors.
import type { FsPort } from "../ports.ts";
import { readState } from "../state-file.ts";
import { isFinished, type Goal } from "./goal.ts";

const VERSION = 1;
/** Finished goals kept for reading back; older ones leave the file. */
export const FINISHED_KEPT = 200;

export interface GoalStore {
  /** The conversation's goal that is not finished, if any. */
  current(conversationId: string): Goal | undefined;
  /** The conversation's unfinished goal, or else the one that finished last. */
  latest(conversationId: string): Goal | undefined;
  get(id: string): Goal | undefined;
  save(goal: Goal): void;
  all(): readonly Goal[];
  /** Drops every goal of the conversations named, finished or not: the conversation is gone. */
  forget(gone: (conversationId: string) => boolean): void;
  /** After a restart nothing runs unattended: every running goal becomes paused, unless resuming was asked for. */
  pauseForRestart(now: number, resumeAfterRestart?: boolean): Goal[];
}

function read(fs: FsPort, path: string): Goal[] {
  return readState(fs, path, (data) => {
    const file = data as { version?: number; goals?: Goal[] } | null;
    return file?.version === VERSION && Array.isArray(file.goals) ? file.goals : undefined;
  }) ?? [];
}

export function openGoalStore(fs: FsPort, path: string): GoalStore {
  let goals = read(fs, path);

  const write = (next: Goal[]) => {
    const finished = next.filter(isFinished).sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0)).slice(0, FINISHED_KEPT);
    const kept = [...next.filter((goal) => !isFinished(goal)), ...finished];
    fs.writeAtomic(path, JSON.stringify({ version: VERSION, goals: kept }));
    goals = kept;
  };

  return {
    current: (conversationId) => goals.find((goal) => goal.conversationId === conversationId && !isFinished(goal)),
    latest: (conversationId) => {
      const own = goals.filter((goal) => goal.conversationId === conversationId);
      return own.find((goal) => !isFinished(goal)) ?? own.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0];
    },
    get: (id) => goals.find((goal) => goal.id === id),
    all: () => goals,
    forget(gone) {
      if (goals.some((goal) => gone(goal.conversationId))) write(goals.filter((goal) => !gone(goal.conversationId)));
    },
    save(goal) {
      const other = goals.find((g) => g.conversationId === goal.conversationId && g.id !== goal.id && !isFinished(g));
      if (other && !isFinished(goal)) throw new Error(`conversation ${goal.conversationId} already has goal ${other.id}`);
      write([...goals.filter((g) => g.id !== goal.id), goal]);
    },
    pauseForRestart(now, resumeAfterRestart = false) {
      if (resumeAfterRestart) return [];
      const paused: Goal[] = [];
      const next = goals.map((goal) => {
        if (goal.status !== "active" && goal.status !== "waiting") return goal;
        const changed: Goal = { ...goal, status: "paused", pauseReason: "restart", pauseDetail: "The app restarted. Resume to continue.", pauseWhy: { code: "restart" }, updatedAt: now };
        // A question or an approval lives inside its turn, and the turn is gone: resuming must not wait on it.
        if (changed.waitingOn?.kind === "person" || changed.waitingOn?.kind === "approval") delete changed.waitingOn;
        paused.push(changed);
        return changed;
      });
      if (paused.length) write(next);
      return paused;
    },
  };
}
