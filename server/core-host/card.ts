// Copyright (c) 2026 the Perseva authors.
import { counts, isFinished, lifeTurns, type Goal, type PauseCode } from "../../core/goals/goal.ts";
import type { GroupGoalRunCardData, GroupGoalRunStatus } from "../../shared/group-goal-run.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { conversationLanguage, serverLine, type ServerLineKey } from "../server-lines.ts";

const DETAIL_MAX = 500;
const clean = (text: string, max = DETAIL_MAX): string => redactSecretsInText(text.replace(/\s+/g, " ").trim()).slice(0, max);

/** Words a line from the packs in the language of the conversation's person. */
export type Line = (key: ServerLineKey, params?: Readonly<Record<string, string | number>>) => string;

export function cardStatus(goal: Goal): GroupGoalRunStatus {
  if (goal.status === "active") return "working";
  if (goal.status === "waiting") return goal.waitingOn?.kind === "person" ? "needs-input" : "working";
  return goal.status;
}

const WAITING: Record<NonNullable<Goal["waitingOn"]>["kind"], ServerLineKey> = {
  person: "server.goal.waitingPerson",
  teammate: "server.goal.waitingTeammate",
  job: "server.goal.waitingJob",
  "sign-in": "server.goal.waitingSignIn",
  approval: "server.goal.waitingApproval",
};

const PAUSED: Record<PauseCode, ServerLineKey> = {
  person: "server.goal.pausedPerson",
  "turn-stopped": "server.goal.pausedTurnStopped",
  turns: "server.goal.pausedTurns",
  time: "server.goal.pausedTime",
  "no-progress": "server.goal.pausedNoProgress",
  restart: "server.goal.pausedRestart",
  limit: "server.goal.pausedLimit",
  "daily-budget": "server.goal.pausedDailyBudget",
  allowance: "server.goal.pausedAllowance",
  "limit-cooldown": "server.goal.pausedLimitCooldown",
  busy: "server.goal.pausedBusy",
  "start-failed": "server.goal.pausedStartFailed",
  "step-failed": "server.goal.pausedStepError",
  "host-stopped": "server.goal.pausedHostStopped",
};

function pausedLine(goal: Goal, line: Line): string {
  const why = goal.pauseWhy ?? { code: "person" as const };
  const error = why.error ? clean(why.error, 300) : "";
  if (why.code === "step-failed" && !error) return line("server.goal.pausedStepFailed");
  return line(PAUSED[why.code], { turns: why.turns ?? goal.maxTurns, error });
}

/** The card's second line: why the goal stands where it does. Evidence and blockers are the bot's own words. */
export function cardDetail(goal: Goal, line: Line): string {
  if (goal.status === "paused") return pausedLine(goal, line);
  if (goal.status === "completed") return goal.evidence ?? "";
  if (goal.status === "blocked") return goal.blocker ?? "";
  if (goal.status === "stopped") return line("server.goal.stopped");
  if (goal.status === "waiting" && goal.waitingOn) return line(WAITING[goal.waitingOn.kind]);
  const next = goal.items.find((item) => item.status === "doing") ?? goal.items.find((item) => item.status === "open");
  return next ? line("server.goal.next", { item: clean(next.text, 200) }) : "";
}

export function goalCard(goal: Goal, botName: string, line: Line): GroupGoalRunCardData {
  const c = counts(goal);
  const finished = isFinished(goal);
  const detail = clean(cardDetail(goal, line));
  return {
    runId: goal.id,
    goal: clean(goal.objective, 600),
    status: cardStatus(goal),
    coordinatorBotId: goal.botId,
    coordinatorName: clean(botName, 80),
    turnCount: finished ? lifeTurns(goal) : goal.turns,
    maxTurns: goal.maxTurns,
    ...(detail ? { detail } : {}),
    startedAt: goal.createdAt,
    ...(goal.finishedAt !== undefined ? { finishedAt: goal.finishedAt } : {}),
    list: {
      goalId: goal.id,
      done: c.done,
      total: c.total,
      items: goal.items.map((item) => ({ id: item.id, text: clean(item.text, 200), status: item.status, ...(item.note ? { note: clean(item.note, 200) } : {}) })),
      ...(goal.doneWhen ? { doneWhen: clean(goal.doneWhen, 300) } : {}),
      ...(goal.evidence ? { evidence: clean(goal.evidence) } : {}),
      ...(goal.status === "completed" && goal.checked ? { checked: goal.checked } : {}),
      can: { pause: !finished && goal.status !== "paused", resume: goal.status === "paused", stop: !finished },
    },
  };
}

const STATE: Record<GroupGoalRunStatus, ServerLineKey> = {
  working: "server.teammates.goal.working",
  completed: "server.teammates.goal.completed",
  "needs-input": "server.teammates.goal.needsInput",
  blocked: "server.teammates.goal.blocked",
  "limit-reached": "server.teammates.goal.limitReached",
  paused: "server.teammates.goal.paused",
  stopped: "server.teammates.goal.stopped",
  failed: "server.teammates.goal.failed",
};

/** The card as one line, for a client that shows no cards. */
export function cardLine(card: GroupGoalRunCardData, line: Line): string {
  const counted = { goal: card.goal, done: card.list?.done ?? 0, total: card.list?.total ?? 0 };
  const summary = card.detail ? line("server.goal.summaryDetail", { ...counted, detail: card.detail }) : line("server.goal.summary", counted);
  return line(STATE[card.status], { detail: summary });
}

interface CardMessage {
  id: string;
  goalRun?: GroupGoalRunCardData;
}

export interface GoalCardSinkDeps {
  bot(id: string): { id: string; name: string; color: string } | null | undefined;
  messagesFor(threadId: string): readonly CardMessage[];
  append(threadId: string, message: { role: "bot"; kind: "goal.run"; text: string; from: { botId: string; name: string; color: string }; goalRun: GroupGoalRunCardData }): { id: string };
  patch(threadId: string, messageId: string, patch: { text: string; goalRun: GroupGoalRunCardData }): unknown;
  /** The language of a conversation's person; the server's own when not given. */
  language?(threadId: string): string | undefined;
}

/** One card per goal in its conversation, created when the goal opens and rewritten as it changes. */
export function createGoalCardSink(deps: GoalCardSinkDeps) {
  const cards = new Map<string, string>();
  const shown = new Map<string, string>();

  function find(goal: Goal): string | undefined {
    const known = cards.get(goal.id);
    if (known) return known;
    const found = deps.messagesFor(goal.conversationId).find((message) => message.goalRun?.runId === goal.id)?.id;
    if (found) cards.set(goal.id, found);
    return found;
  }

  const lineFor = (threadId: string): Line => {
    const language = (deps.language ?? conversationLanguage)(threadId);
    return (key, params) => serverLine(language, key, params);
  };

  return {
    /** The goal as its card, worded for its conversation's person. */
    card(goal: Goal): GroupGoalRunCardData {
      return goalCard(goal, deps.bot(goal.botId)?.name ?? "", lineFor(goal.conversationId));
    },

    show(goal: Goal): void {
      const bot = deps.bot(goal.botId);
      if (!bot) return;
      const line = lineFor(goal.conversationId);
      const card = goalCard(goal, bot.name, line);
      const text = cardLine(card, line);
      const fingerprint = JSON.stringify(card);
      if (shown.get(goal.id) === fingerprint) return;
      const messageId = find(goal);
      if (messageId) deps.patch(goal.conversationId, messageId, { text, goalRun: card });
      else cards.set(goal.id, deps.append(goal.conversationId, { role: "bot", kind: "goal.run", text, from: { botId: bot.id, name: bot.name, color: bot.color }, goalRun: card }).id);
      shown.set(goal.id, fingerprint);
      if (isFinished(goal)) {
        cards.delete(goal.id);
        shown.delete(goal.id);
      }
    },
  };
}

export type GoalCardSink = ReturnType<typeof createGoalCardSink>;
