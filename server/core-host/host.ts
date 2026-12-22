// Copyright (c) 2026 the Perseva authors.
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";

import { compose, withoutRepeats, type PromptPart } from "../../core/context/prompt.ts";
import { memoryBudget, slabFor } from "../../core/context/slabs.ts";
import { CLIENT_ROOM_KEEPS, apiCallParts, clientRoomParts, longCommandsPart, ruleParts } from "../../core/context/rules.ts";
import { openEventLog, type EventLog } from "../../core/events/log.ts";
import { editItems, openGoal, pauseGoal, resumeGoal, setWaiting, stopGoal, type Goal, type GoalResult, type PauseReason, type PauseWhy } from "../../core/goals/goal.ts";
import { afterTurn, continuationText, goalPart } from "../../core/goals/loop.ts";
import { openGoalStore } from "../../core/goals/store.ts";
import { afterTurn as memoryAfterTurn, shortTermPart } from "../../core/memory/short-term.ts";
import type { MemorySource } from "../../core/memory/recall.ts";
import { thingFiles, thingsIn } from "../../core/memory/things.ts";
import { openShortTermStore } from "../../core/memory/store.ts";
import type { ClockPort, FsPort } from "../../core/ports.ts";
import { readState } from "../../core/state-file.ts";
import { questionResultText, REPEAT_WINDOW_MS, routeQuestion, type AnswerStatus, type Destination } from "../../core/questions/route.ts";
import { GOAL_TOOL_NAMES, runGoalTool, type ToolResult } from "../../core/tools/goal.ts";
import { NOTE_TOOL, runNoteTool } from "../../core/tools/note.ts";
import { runSoulTool, SOUL_TOOL } from "../../core/tools/soul.ts";
import { runThingTool, THING_TOOL } from "../../core/tools/thing.ts";
import { bringsInOutsideText, type SoulMode } from "../../core/soul/soul.ts";
import type { BackgroundGate } from "./background.ts";
import { createJobs, nodeJobPorts, type JobPorts } from "./jobs.ts";
import { DELEGATED_TOOL_NAMES, runDelegatedTool, type TypedOutcome } from "../../core/delegation/outcome.ts";
import { createThingKeeper } from "./thing-keeper.ts";
import { createTurnRecall } from "./turn-recall.ts";
import { JOB_TOOLS, jobFiles, offerText, wakeText, type Job } from "../../core/jobs/job.ts";
import { arrivals, arrivalText, mayContinue } from "../../core/turn/arrival.ts";
import { settle, type TurnOutcome } from "../../core/turn/outcome.ts";
import { announcesLaterWork, arrangesLaterWork, CARRY_ON_NUDGE, leavesBotToIt, PROMISE_MAX_CHARS, PROMISE_NUDGE } from "../../core/turn/promise.ts";
import { createGovernor, type AdmissionToken, type GovernorCaps } from "../../core/usage/governor.ts";
import { nodeFs, systemClock } from "./ports.ts";

/** The ids of the server's parts that change from turn to turn. */
export const VOLATILE_SECTION_IDS: ReadonlySet<string> = new Set([
  "memory", "mentions", "outstanding", "teammate-questions", "long-waits", "recent", "availability", "active-routines",
  "plan", "assignment", "routine-execution", "skill-instructions", "playbooks", "device-place", "files",
]);

export const BUSY_RETRY_MS = 500;
export const BUSY_RETRIES = 120;
/** Most approvals are answered by a rule at once; only one still open after this long is the person's to answer. */
export const APPROVAL_GRACE_MS = 1_500;
/** What a turn counts toward a cap when its engine reported no usage at all: a cap that counted nothing would never bind. */
export const UNREPORTED_TURN_UNITS = 20_000;
/** Conversations whose event log is kept open in memory. The least recently used one with no turn running is closed. */
export const OPEN_LOGS_MAX = 200;

export interface HostSection {
  id: string;
  label: string;
  text: string;
  bytes: number;
}

export interface HostPrompt {
  text: string;
  sections: HostSection[];
  stable: string;
  volatile: string;
}

/** What the host needs from a runtime event; the server's bus's events fit it. */
export type HostEvent = { threadId: string; turnId?: string; itemId?: string } & (
  | { type: "turn.started" }
  | { type: "item.started"; itemType: string; title?: string }
  | { type: "item.completed"; itemType: string; ok?: boolean; text?: string }
  | { type: "turn.completed"; ok: boolean; stopReason?: string | null; usage?: { input: number; output: number; cachedInput?: number } }
  | { type: "thread.token-usage.updated"; contextTokens?: number; contextWindow?: number }
  | { type: "context.compacted" }
  | { type: "request.opened"; requestType: "permission" | "question"; requestId?: string }
  | { type: "request.resolved"; behavior: "allow" | "deny" | "answer"; source: "user" | "auto" | "timeout" | "system" | "unavailable" | "peer"; requestId?: string }
);

/** A question delegated work parked for its requester. Every field is a typed fact from the coordinator. */
export interface DelegatedQuestionFacts {
  assignmentId: string;
  botId: string;
  question: string;
  oneWay: boolean;
  requesterDecides: boolean;
  personThreadId?: string;
}

export interface CoreHostDeps {
  dataDir: string;
  knows(botId: string): boolean;
  startTurn(botId: string, text: string, opts: { threadId: string; cardContinuation: true }): Promise<unknown>;
  canStart(botId: string, threadId: string): boolean;
  caps(): GovernorCaps;
  /** The bot's long-term memory files, for recall. Absent: nothing is recalled. */
  /** What a bot's memory files hold, for a turn in the conversation named: on a team, that conversation's own layer
   * and the team's. With no conversation named, the bot's own files. */
  memorySources?(botId: string, threadId?: string): MemorySource[];
  recalls?(): boolean; // whether a turn is given what those files say about its message (absent: it is); the bot's tools read them either way
  /** Writes one of the bot's memory files where the server's memory store keeps them, journaled so the person can undo
   * it. Throws with words for the bot when refused. Absent: the bot cannot keep things. */
  writeMemory?(botId: string, threadId: string, path: string, text: string): void;
  /** The bot's soul where the server's profile store keeps it. Absent: the bot has no soul tool. */
  soul?: {
    read(botId: string): string;
    mode(botId: string): SoulMode;
    /** Writes it with its history and its undo; "pending" when the person is asked first, always so with `ask`. Throws
     * with words for the bot. */
    apply(botId: string, threadId: string, text: string, reason: string, ask: boolean): "applied" | "pending" | "trying";
  };
  /** Whether the turn now running in a conversation is doing work someone handed over. Absent: none is. */
  handed?(threadId: string): boolean;
  /** Whether this bot has handed work out from this conversation whose result will come back and start it again. */
  awaitsTeammates?(botId: string, threadId: string): boolean;
  /** The tool a bot's AI asks the person with inside a step; null when it has none. Absent: ask_user. */
  askTool?(botId: string): string | null;
  /** The person runs this install themselves (not a hosted Cloud): a bot is then told whose machine it is on. */
  ownInstall?(): boolean;
  /** Commands a bot leaves running after a step. Absent: bots have none. */
  jobs?: {
    /** Whether a command this bot's engine starts outlives the step and can be watched from this computer. */
    supported(botId: string): boolean;
    /** The folder a conversation works in; null when it has none. */
    folder(botId: string, threadId: string): string | null;
    ports?: JobPorts;
  };
  /** How long a question waits for the person; absent or 0 waits for as long as the turn lives. */
  questionWaitMs?(): number;
  /** Ends an engine's wait on a question with words for the bot. The question stays answerable by the person, late. */
  expireQuestion?(threadId: string, requestId: string, text: string): Promise<unknown>;
  /** Shows the goal's card as the goal stands now; the card is where the person reads why a goal paused. */
  show?(goal: Goal): void;
  engineOf?(botId: string, threadId: string): { name: string; model: string };
  /** Whether the host may start a step of its own in this conversation to hold the bot to a promise. Absent: it may.
   * A conversation someone outside was given is never continued on the host's say. */
  mayNudge?(botId: string, threadId: string): boolean;
  /** Why the app itself stopped a turn, in its own words, when it did: a call that kept failing the same way, a
   * connection being changed. Nothing when the person pressed Stop, or the turn was not stopped by the app. */
  stoppedBecause?(threadId: string, turnId: string): string | undefined;
  /** A turn ended in a failure that was not a usage limit: a place to count it, for whoever keeps the app working. */
  failed?(failure: { botId: string; threadId: string; kind: string; detail: string }): void;
  /** The used part, 0 to 1, of the provider allowance of a bot's engine, when the provider reports one. With it, a
   * goal's own steps stop at nine tenths and work nobody is waiting for at seven, so the person's own turns keep the rest. */
  allowanceUsed?(botId: string): number | undefined;
  /** Whether the owner has this bot's memory switched on. Absent: it is. */
  memoryOn?(botId: string): boolean;
  /** Minutes east of UTC where the owner's day starts at midnight: a daily budget is the owner's day, not UTC's. */
  dayOffsetMinutes?(): number;
  fs?: FsPort;
  clock?: ClockPort;
  newId?: () => string;
  schedule?(run: () => void, ms: number): void;
  log?(line: string): void;
}

interface LiveTurn {
  turnId: string;
  botId: string;
  toolsStarted: number;
  toolsFinished: number;
  reply: ReturnType<typeof createHash>;
  replied: boolean;
  itemsChanged: boolean;
  continuation: boolean;
  token?: AdmissionToken;
  /** What this turn has asked the person and not yet had answered, by request id. */
  asks: Map<string, "person" | "approval">;
  /** Questions the host stopped waiting on: their resolution is a timeout, whoever the engine says answered. */
  expired: Set<string>;
  /** How much the turn has said, in characters, and the last thing it said. */
  said: number;
  tail: string;
  /** A tool the turn called arranges later work by itself. */
  arranged: boolean;
  /** A tool the turn called can have brought in words that are neither the person's nor the bot's own. */
  readOutside: boolean;
}

function answerStatus(event: Extract<HostEvent, { type: "request.resolved" }>): AnswerStatus {
  if (event.source === "timeout") return "timed_out";
  if (event.source === "unavailable") return "undelivered";
  if (event.source === "system" || event.behavior === "deny") return "skipped";
  return "answered";
}

export function createCoreHost(deps: CoreHostDeps) {
  const fs = deps.fs ?? nodeFs;
  const clock = deps.clock ?? systemClock;
  const newId = deps.newId ?? randomUUID;
  const schedule = deps.schedule ?? ((run, ms) => void setTimeout(run, ms).unref?.());
  const log = deps.log ?? (() => {});
  const root = join(deps.dataDir, "core");
  const goals = openGoalStore(fs, join(root, "goals.json"));
  const memory = openShortTermStore(fs, join(root, "conversations"));
  const governor = createGovernor({ fs, clock, dir: join(root, "usage"), caps: deps.caps, dayOffsetMinutes: deps.dayOffsetMinutes?.() ?? 0 });
  const logs = new Map<string, EventLog>();
  const live = new Map<string, LiveTurn>();
  /** Conversations with a continuation admitted and not yet started. */
  const pending = new Map<string, AdmissionToken>();
  /** Conversations whose continuation turn was just asked of the engine: the next turn to start there is it. */
  const starting = new Map<string, AdmissionToken>(), leftToIt = new Set<string>();
  /** What a turn doing handed-over work said of it with a tool, until whoever settles that turn takes it. */
  const typed = new Map<string, { turnId: string; outcome: TypedOutcome }>();
  /** The last thing a conversation's turn said with one of those tools, until its next turn starts: a routine's run is
   * read after it has ended, by whoever writes its report. */
  const reported = new Map<string, TypedOutcome>();
  /** What ended jobs have to say, by conversation, until a turn there carries it. */
  const wakes = new Map<string, string[]>();
  /** Jobs ended on the bot's or the person's own say: nobody needs waking for those. */
  const quiet = new Set<string>();
  /** Changes a bot made that load only in a new step, by conversation, until a step the host starts carries them. */
  const arrived = new Map<string, string[]>();
  /** How many steps the host started for such changes since the person last wrote in a conversation. */
  const arrivalSteps = new Map<string, number>();
  /** What a step the host starts says first: what ended jobs left, and what is loaded now. It takes both off their lists. */
  const takeNews = (threadId: string): { reports: string[]; loaded: string[]; text: string } => {
    const reports = wakes.get(threadId) ?? [];
    const loaded = arrived.get(threadId) ?? [];
    wakes.delete(threadId);
    arrived.delete(threadId);
    return { reports, loaded, text: [reports.length ? wakeText(reports) : "", loaded.length ? arrivalText(loaded) : ""].filter(Boolean).join("\n\n") };
  };
  /** A step that could not start leaves its news for the next one. */
  const putBack = (threadId: string, news: { reports: string[]; loaded: string[] }): void => {
    if (news.reports.length) wakes.set(threadId, [...news.reports, ...(wakes.get(threadId) ?? [])]);
    if (news.loaded.length) arrived.set(threadId, [...news.loaded, ...(arrived.get(threadId) ?? [])]);
  };
  const jobs = deps.jobs ? createJobs({ fs, clock, newId, statePath: join(root, "jobs.json"), ports: deps.jobs.ports ?? nodeJobPorts, schedule, ended: jobEnded, log }) : null;
  const soulPath = join(root, "soul.json");
  /** When each bot last changed its own soul. */
  const soulChanges: Record<string, number> = (() => {
    return readState(fs, soulPath, (data) => {
      const file = data as { version?: number; changedAt?: Record<string, number> } | null;
      return file?.version === 1 && file.changedAt && typeof file.changedAt === "object" ? { ...file.changedAt } : undefined;
    }) ?? {};
  })();
  /** What the engine last said its context holds, per conversation: the size that picks the slab. */
  const context = new Map<string, { tokens: number; window?: number }>();
  const floorPath = join(root, "engine-floor.json");
  /**
   * The smallest context each bot's engine has ever reported, per bot and engine: about what every one of its calls
   * carries before any conversation (the engine's own prompt and its tool definitions, and ours). Measured on Claude
   * Code that is some 46,000 tokens, and counting it as history put a one-line conversation in slab 13 of 24. It is
   * kept on disk, so a restart in the middle of a long conversation does not take that conversation's size for it.
   */
  const floors: Record<string, number> = readState(fs, floorPath, (data) => {
    const file = data as { version?: number; floors?: Record<string, unknown> } | null;
    if (file?.version !== 1 || !file.floors || typeof file.floors !== "object") return undefined;
    return Object.fromEntries(Object.entries(file.floors).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] >= 0));
  }) ?? {};
  /** Whose conversation each is, as its events said. */
  const botOf = new Map<string, string>();
  const floorKey = (botId: string, threadId: string) => `${botId}|${deps.engineOf?.(botId, threadId)?.name ?? "engine"}`;
  function noteFloor(botId: string, threadId: string, tokens: number): void {
    const key = floorKey(botId, threadId);
    if (tokens <= 0 || (floors[key] !== undefined && floors[key] <= tokens)) return;
    floors[key] = tokens;
    try {
      fs.writeAtomic(floorPath, JSON.stringify({ version: 1, floors }));
    } catch (error) {
      log(`core host: the engine's floor could not be kept: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  /** What a conversation's context holds beyond what every call carries: its history and what was retrieved for it. */
  function varyingOf(botId: string, threadId: string): number {
    const fixed = Math.max(composedFor.get(threadId)?.fixedTokens ?? 0, floors[floorKey(botId, threadId)] ?? 0);
    return Math.max(0, (context.get(threadId)?.tokens ?? 0) - fixed);
  }
  /** What the last prompt composed for a conversation held, logged when its turn starts. */
  const composedFor = new Map<string, { slab: number; fixedTokens: number; varyingTokens: number }>();
  /** What each assignment asked last and when it asked, to notice a question asked again and work that keeps coming back. */
  const asked = new Map<string, { lastQuestion?: string; at: number[] }>();
  const turnRecall = createTurnRecall();
  const writer = `host-${newId()}`;

  function eventLog(threadId: string): EventLog {
    // The id becomes a folder name. Every caller passes one the server made; this holds even if one day one does not.
    if (!/^[\w-]{1,128}$/.test(threadId)) throw new Error("not a conversation id");
    let opened = logs.get(threadId);
    if (opened) {
      // Moved to the end: a Map keeps insertion order, so its first key is the one used longest ago.
      logs.delete(threadId);
      logs.set(threadId, opened);
    }
    if (!opened) {
      for (const [id, log] of logs) {
        if (logs.size < OPEN_LOGS_MAX) break;
        if (live.has(id) || pending.has(id) || starting.has(id)) continue;
        log.release(writer);
        logs.delete(id);
        context.delete(id);
        composedFor.delete(id);
      }
      opened = openEventLog({ fs, clock, path: join(root, "conversations", threadId, "events.ndjson") });
      opened.claim(writer);
      // A turn still open in a log this process has only now opened belongs to a process that is gone.
      opened.recover(writer);
      logs.set(threadId, opened);
    }
    return opened;
  }

  function show(goal: Goal): void {
    try {
      deps.show?.(goal);
    } catch (error) {
      log(`core host: goal card for ${goal.id} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function save(goal: Goal): void {
    goals.save(goal);
    show(goal);
  }

  function pause(goal: Goal, reason: PauseReason, detail: string, why: PauseWhy): void {
    const result = pauseGoal(goal, reason, detail, clock.now(), why);
    if (result.ok) save(result.goal);
  }

  /** Marks the conversation's goal as waiting on what the turn asked, or as working again once nothing is asked. */
  function waitOn(threadId: string, turn: LiveTurn): void {
    const goal = goals.current(threadId);
    if (!goal) return;
    const [ref, kind] = [...turn.asks].find(([, k]) => k === "person") ?? [...turn.asks][0] ?? [];
    const asked = ref && kind ? { kind, ref } : undefined;
    const inTurn = goal.waitingOn?.kind === "person" || goal.waitingOn?.kind === "approval";
    if (asked ? goal.waitingOn?.ref === asked.ref : !inTurn) return;
    save(setWaiting(goal, asked, clock.now()));
  }

  function onAsked(event: Extract<HostEvent, { type: "request.opened" }>, turn: LiveTurn): void {
    const id = event.requestId ?? `ask-${newId()}`;
    if (event.requestType === "question") {
      turn.asks.set(id, "person");
      eventLog(event.threadId).append(writer, { type: "question.opened", turnId: turn.turnId, questionId: id });
      const wait = deps.questionWaitMs?.() ?? 0;
      if (wait > 0 && deps.expireQuestion) {
        schedule(() => {
          if (live.get(event.threadId) !== turn || !turn.asks.has(id)) return;
          turn.expired.add(id);
          deps.expireQuestion!(event.threadId, id, questionResultText({ status: "timed_out" })).catch((error: unknown) => {
            turn.expired.delete(id);
            log(`core host: question ${id} on ${event.threadId} could not be expired: ${error instanceof Error ? error.message : String(error)}`);
          });
        }, wait);
      }
      return waitOn(event.threadId, turn);
    }
    turn.asks.set(id, "approval");
    schedule(() => {
      if (live.get(event.threadId) === turn && turn.asks.has(id)) waitOn(event.threadId, turn);
    }, APPROVAL_GRACE_MS);
  }

  function onAnswered(event: Extract<HostEvent, { type: "request.resolved" }>, turn: LiveTurn): void {
    const id = event.requestId ?? [...turn.asks.keys()].at(-1);
    if (!id || !turn.asks.has(id)) return;
    if (turn.asks.get(id) === "person") eventLog(event.threadId).append(writer, { type: "question.answered", questionId: id, status: turn.expired.has(id) ? "timed_out" : answerStatus(event) });
    turn.asks.delete(id);
    waitOn(event.threadId, turn);
  }

  function startContinuation(goal: Goal, token: AdmissionToken, triesLeft: number): void {
    const { botId, conversationId: threadId } = goal;
    const current = goals.current(threadId);
    if (!current || current.id !== goal.id || current.status !== "active") {
      pending.delete(threadId);
      governor.cancel(token);
      return;
    }
    if (!deps.canStart(botId, threadId)) {
      if (triesLeft > 0) return schedule(() => startContinuation(goal, token, triesLeft - 1), BUSY_RETRY_MS);
      pending.delete(threadId);
      governor.cancel(token);
      return pause(current, "engine", "The conversation stayed busy, so the next step could not start. Resume to continue.", { code: "busy" });
    }
    pending.delete(threadId);
    starting.set(threadId, token);
    const news = takeNews(threadId);
    deps.startTurn(botId, news.text ? `${news.text}\n\n${continuationText(current)}` : continuationText(current), { threadId, cardContinuation: true }).catch((error: unknown) => {
      starting.delete(threadId);
      governor.cancel(token);
      putBack(threadId, news);
      const latest = goals.current(threadId);
      const said = error instanceof Error ? error.message : String(error);
      if (latest && latest.id === goal.id) pause(latest, "engine", `The next step could not start: ${said}`, { code: "start-failed", error: said });
    });
  }

  function allowance(botId: string): { allowanceUsed?: number } {
    let used: number | undefined;
    try { used = deps.allowanceUsed?.(botId); } catch { /* an allowance that cannot be read is an allowance not known */ }
    return typeof used === "number" && Number.isFinite(used) ? { allowanceUsed: used } : {};
  }

  function continueGoal(goal: Goal): void {
    if (pending.has(goal.conversationId) || starting.has(goal.conversationId)) return;
    const admission = governor.admit({ purpose: "goal_continuation", botId: goal.botId, conversationId: goal.conversationId, ...allowance(goal.botId) });
    if (admission.kind !== "go") {
      const code = admission.reason === "allowance" ? "allowance" : admission.reason === "limit-pause" ? "limit-cooldown" : "daily-budget";
      return pause(goal, "governor", admission.detail, { code });
    }
    pending.set(goal.conversationId, admission.token);
    schedule(() => startContinuation(goal, admission.token, BUSY_RETRIES), 0);
  }

  function afterSettled(threadId: string, turn: LiveTurn, outcome: TurnOutcome, stopReason: string | null | undefined): void {
    if ((outcome.kind === "failed" && outcome.failure === "limit") || stopReason === "quota") governor.noteLimitError();
    if (outcome.kind === "failed" && outcome.failure !== "limit" && stopReason !== "interrupted" && stopReason !== "quota") {
      try { deps.failed?.({ botId: turn.botId, threadId, kind: outcome.failure, detail: outcome.detail }); } catch { /* counting a failure must never add one */ }
    }
    const goal = goals.current(threadId);
    if (!goal || goal.status === "paused") return;
    if (stopReason === "interrupted" || outcome.kind === "stopped") {
      // The app stops a step itself too, and then the card says so and why: "the turn was stopped" would read as the person's doing.
      const cause = deps.stoppedBecause?.(threadId, turn.turnId)?.trim();
      if (cause) return pause(goal, "engine", `The app stopped this step: ${cause}`, { code: "host-stopped", error: cause });
      return pause(goal, "person", "The turn was stopped. Resume to continue.", { code: "turn-stopped" });
    }
    if (outcome.kind === "failed") {
      if (outcome.failure === "limit" || stopReason === "quota") return pause(goal, "limit", "The engine reached its usage limit. Resume when it has reset.", { code: "limit" });
      return pause(goal, "engine", `The last step failed: ${outcome.detail}`, { code: "step-failed", ...(stopReason ? { error: stopReason } : {}) });
    }
    const step = afterTurn(goal, { toolCalls: turn.toolsStarted, replyDigest: turn.reply.digest("hex"), itemsChanged: turn.itemsChanged, continuation: turn.continuation }, clock.now());
    if (!step.goal) return;
    save(step.goal);
    if (step.action === "pause") return pause(step.goal, step.reason, step.detail, step.why);
    if (step.action !== "continue") return;
    // The bot has done what it could beside a command it left running: the goal waits for that, and does not spin.
    const running = wakes.get(threadId)?.length ? [] : jobs?.running(threadId) ?? [];
    if (running.length) return save(setWaiting(step.goal, { kind: "job", ref: running[0]!.id }, clock.now()));
    // A teammate's result starts the bot again by itself: a step of the host's meanwhile could only say "still waiting".
    if (deps.awaitsTeammates?.(turn.botId, threadId)) return save(setWaiting(step.goal, { kind: "teammate", ref: threadId }, clock.now()));
    continueGoal(step.goal);
  }

  function jobEnded(job: Job, report: string): void {
    if (quiet.delete(job.id)) return;
    wakes.set(job.conversationId, [...(wakes.get(job.conversationId) ?? []), report]);
    schedule(() => void attempt("waking the bot for work that ended", job.conversationId, () => deliverWakes(job.botId, job.conversationId)), 0);
  }

  /**
   * Starts a turn that tells the bot what its ended jobs left, and what it changed that is loaded now. While a turn
   * runs or one is about to, the news waits for it to end; while a goal is paused it waits for the resume, and goes
   * with its next step.
   */
  function deliverWakes(botId: string, threadId: string): void {
    const ended = Boolean(wakes.get(threadId)?.length);
    if ((!ended && !arrived.get(threadId)?.length) || live.has(threadId) || pending.has(threadId) || starting.has(threadId)) return;
    const goal = goals.current(threadId);
    if (goal?.status === "paused") return;
    if (ended && goal?.waitingOn?.kind === "job") save(setWaiting(goal, undefined, clock.now()));
    const admission = governor.admit({ purpose: ended ? "job_wake" : "tools_arrived", botId, conversationId: threadId, ...allowance(botId) });
    if (admission.kind !== "go") {
      const held = goals.current(threadId);
      if (held) return pause(held, "governor", admission.detail, { code: admission.reason === "allowance" ? "allowance" : admission.reason === "limit-pause" ? "limit-cooldown" : "daily-budget" });
      return log(`core host: work that ended on ${threadId} was not followed up: ${admission.detail}`);
    }
    pending.set(threadId, admission.token);
    schedule(() => startWake(botId, threadId, admission.token, BUSY_RETRIES), 0);
  }

  function startWake(botId: string, threadId: string, token: AdmissionToken, triesLeft: number): void {
    const giveUp = () => { if (pending.get(threadId) === token) pending.delete(threadId); governor.cancel(token); };
    if (pending.get(threadId) !== token || (!wakes.get(threadId)?.length && !arrived.get(threadId)?.length)) return giveUp();
    if (!deps.canStart(botId, threadId)) {
      if (triesLeft > 0) return schedule(() => startWake(botId, threadId, token, triesLeft - 1), BUSY_RETRY_MS);
      return giveUp();
    }
    const news = takeNews(threadId);
    if (news.loaded.length) arrivalSteps.set(threadId, (arrivalSteps.get(threadId) ?? 0) + 1);
    pending.delete(threadId);
    starting.set(threadId, token);
    deps.startTurn(botId, news.text, { threadId, cardContinuation: true }).catch((error: unknown) => {
      starting.delete(threadId);
      governor.cancel(token);
      putBack(threadId, news);
      log(`core host: the turn for work that ended on ${threadId} could not start: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  function jobTool(botId: string, threadId: string, name: string, input: unknown): { text: string; isError?: boolean } {
    const args = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
    if (!jobs || !deps.jobs) return { text: "Background commands are not available here.", isError: true };
    if (name === "run_command") {
      if (!deps.jobs.supported(botId)) {
        return { text: "A command cannot be left running here: this bot's engine or computer ends it with the step. Run it within one step with a time limit, or check on it later with wait_until.", isError: true };
      }
      if (typeof args.command !== "string") return { text: "run_command needs command: the one command to leave running.", isError: true };
      const folder = deps.jobs.folder(botId, threadId);
      if (!folder) return { text: "This conversation has no folder to work in, so a command left running would have nowhere to write its output.", isError: true };
      const offer = jobs.offer({
        botId, conversationId: threadId, command: args.command, folder,
        ...(typeof args.cwd === "string" ? { cwd: args.cwd } : {}), ...(args.timeout_s !== undefined ? { timeoutS: args.timeout_s as number } : {}),
      });
      return offer.ok ? { text: offerText(offer.job) } : { text: offer.message, isError: true };
    }
    if (args.action === "list") return { text: jobs.list(threadId).map((job) => jobs.report(job)).join("\n\n") || "You have no background jobs in this conversation." };
    if (args.action !== "poll" && args.action !== "kill") return { text: "action is poll, kill or list.", isError: true };
    const job = typeof args.job_id === "string" ? jobs.get(threadId, args.job_id) : undefined;
    if (!job) return { text: "There is no such job in this conversation. job with action list shows the ones there are.", isError: true };
    if (args.action === "poll") return { text: jobs.report(job) };
    quiet.add(job.id);
    const stopped = jobs.kill(job);
    quiet.delete(job.id);
    if (stopped) return { text: job.status === "offered" ? `Job ${job.id} was never started and is forgotten.` : jobs.report(job) };
    return { text: `The app could not show that the running process is this job's, so it stopped nothing. Stop it with your shell tool: its process id is in ${jobFiles(job.folder, job.id).pid}.`, isError: true };
  }

  /**
   * A turn the person took part in that ended on a promise of later work, with no goal, wait, routine or hand-off to
   * keep it: nothing would ever happen. The turn is marked, and the bot is told once to do the work or arrange it. The
   * step that follows is never itself held to a promise, so this costs one step at most.
   */
  function afterPromise(threadId: string, turn: LiveTurn, outcome: TurnOutcome): void {
    const alone = leftToIt.delete(threadId);
    if (outcome.kind !== "replied" || turn.arranged) return;
    // Only a turn the person started: never a goal's own step, a client's turn, or the reminder itself.
    if (turn.token && turn.token.purpose !== "person_turn") return;
    if (goals.current(threadId) || pending.has(threadId) || starting.has(threadId)) return;
    if (!alone && !announcesLaterWork(turn.tail, turn.said)) return;
    if (deps.mayNudge && !deps.mayNudge(turn.botId, threadId)) return;
    eventLog(threadId).append(writer, { type: "turn.promised", turnId: turn.turnId });
    const admission = governor.admit({ purpose: "promise_nudge", botId: turn.botId, conversationId: threadId, ...allowance(turn.botId) });
    if (admission.kind !== "go") return log(`core host: a promise on ${threadId} was not followed up: ${admission.detail}`);
    pending.set(threadId, admission.token);
    schedule(() => startNudge(turn.botId, threadId, admission.token, BUSY_RETRIES, alone ? CARRY_ON_NUDGE : PROMISE_NUDGE), 0);
  }

  function startNudge(botId: string, threadId: string, token: AdmissionToken, triesLeft: number, words: string): void {
    const giveUp = () => { if (pending.get(threadId) === token) pending.delete(threadId); governor.cancel(token); };
    // The person wrote again, or a goal was opened, while this waited: what they asked for now comes first.
    if (pending.get(threadId) !== token || goals.current(threadId)) return giveUp();
    if (!deps.canStart(botId, threadId)) {
      if (triesLeft > 0) return schedule(() => startNudge(botId, threadId, token, triesLeft - 1, words), BUSY_RETRY_MS);
      return giveUp();
    }
    pending.delete(threadId);
    starting.set(threadId, token);
    deps.startTurn(botId, words, { threadId, cardContinuation: true }).catch((error: unknown) => {
      if (starting.get(threadId) === token) starting.delete(threadId);
      governor.cancel(token);
      log(`core host: a promise on ${threadId} could not be followed up: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  /** One step of settling a turn. A step that fails (a full disk, a ledger that cannot be written) is logged and the rest
   * still run: what must never happen is a goal left "working" with nothing running because a record could not be kept. */
  const today = (): string => new Date(clock.now() + (deps.dayOffsetMinutes?.() ?? 0) * 60_000).toISOString().slice(0, 10);
  const keeper = createThingKeeper({
    keeps: (botId) => deps.knows(botId) && Boolean(deps.memorySources && deps.writeMemory) && deps.memoryOn?.(botId) !== false,
    sources: (botId, threadId) => deps.memorySources?.(botId, threadId) ?? [],
    write: (botId, threadId, path, text) => deps.writeMemory?.(botId, threadId, path, text),
    today, attempt,
  });
  function attempt(what: string, threadId: string, run: () => void): boolean {
    try {
      run();
      return true;
    } catch (error) {
      log(`core host: ${what} on ${threadId} failed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  function onTurnCompleted(event: Extract<HostEvent, { type: "turn.completed" }>, turn: LiveTurn): void {
    const threadId = event.threadId;
    live.delete(threadId);
    attempt("closing the turn's questions", threadId, () => {
      // A question asked inside a turn cannot outlive it.
      for (const [id, kind] of turn.asks) if (kind === "person") eventLog(threadId).append(writer, { type: "question.answered", questionId: id, status: "skipped" });
    });
    turn.asks.clear();
    attempt("clearing what the goal waited on", threadId, () => waitOn(threadId, turn));
    const limitReached = event.stopReason === "quota";
    const waitingOn = goals.current(threadId)?.waitingOn;
    const outcome = settle({
      ending: {
        ...(turn.replied ? { replyMessageId: turn.turnId } : {}),
        stopReason: event.stopReason === "interrupted" ? "interrupted" : event.ok ? "end_turn" : "error",
        ...(event.ok ? {} : { errorDetail: event.stopReason ?? "The engine reported a failure." }),
        limitReached,
        unfinishedToolCalls: event.ok ? 0 : Math.max(0, turn.toolsStarted - turn.toolsFinished),
      },
      ...(waitingOn ? { openWait: { on: waitingOn.kind, ref: waitingOn.ref } } : {}),
      ...(turn.continuation ? { mayBeSilent: { why: "A goal step that only did work." } } : {}),
    });
    attempt("recording the turn's outcome", threadId, () => void eventLog(threadId).append(writer, { type: "turn.settled", turnId: turn.turnId, outcome }));
    const token = turn.token;
    if (token) {
      attempt("recording the turn's usage", threadId, () => {
        const usage = event.usage;
        const reported = usage && usage.input + usage.output + (usage.cachedInput ?? 0) > 0;
        governor.record(token, reported
          ? { inputTokens: usage.input, cachedInputTokens: usage.cachedInput ?? 0, outputTokens: usage.output }
          : { inputTokens: UNREPORTED_TURN_UNITS, cachedInputTokens: 0, outputTokens: 0, estimated: true },
        deps.engineOf?.(turn.botId, threadId) ?? { name: "unknown", model: "unknown" });
      });
    }
    // A goal's own steps do not age what was decided: only turns the person took part in do.
    if (!turn.continuation) {
      attempt("keeping working memory", threadId, () => {
        const kept = memoryAfterTurn(memory.get(threadId, clock.now()), clock.now(), Boolean(goals.current(threadId)));
        if (kept.memory.decisions.length || kept.memory.state || kept.leaving.length) {
          memory.save(kept.memory);
          memory.archive(threadId, kept.leaving, "decision");
        }
      });
    }
    if (!attempt("deciding the goal's next step", threadId, () => afterSettled(threadId, turn, outcome, event.stopReason))) {
      // The goal could not be moved on. Pausing is tried once more on its own, so the card says something true.
      attempt("pausing the goal after that failure", threadId, () => {
        const goal = goals.current(threadId);
        if (goal && goal.status !== "paused") pause(goal, "engine", "The last step could not be recorded. Resume to continue.", { code: "step-failed" });
      });
    }
    attempt("holding the bot to what it promised", threadId, () => afterPromise(threadId, turn, outcome));
    // A step the person stopped, or one that failed, is not followed by a step of the host's own for what it changed.
    if (!event.ok || event.stopReason === "interrupted") arrived.delete(threadId);
    attempt("waking the bot for work that ended", threadId, () => deliverWakes(turn.botId, threadId));
  }

  return {
    knows: deps.knows,
    goals,
    governor,

    /** After a restart: nothing runs unattended, and turns cut short are settled as failed by restart. */
    recover(): Goal[] {
      const paused = goals.pauseForRestart(clock.now());
      for (const goal of paused) {
        eventLog(goal.conversationId);
        show(goal);
      }
      attempt("ending the jobs a restart left", "jobs", () => jobs?.recover());
      return paused;
    },

    /** What this turn said of its handed-over work with a tool, once: the last thing it said wins. */
    typedOutcome(threadId: string, turnId: string | undefined): { typed?: TypedOutcome } {
      const said = typed.get(threadId);
      if (!said) return {};
      typed.delete(threadId);
      return said.turnId === turnId ? { typed: said.outcome } : {};
    },

    /** What the last turn of a conversation said of its work with a tool, if it did: for a routine's run, whose report
     * is written from this in place of the wording of its reply. */
    saidTyped: (threadId: string): TypedOutcome | undefined => reported.get(threadId),

    /** The app is closing: commands its bots left running are stopped. */
    stopJobs(): void {
      jobs?.stopAll();
    },
    /** Looks at every open job now; what a timer does by itself, for a caller that cannot wait for it. */
    lookAtJobs(): void {
      jobs?.tick();
    },

    /** The server's sections, rendered with headings, plus the harness's own rules and the open goal. */
    recompose(sections: readonly { id: string; label: string; text: string }[], threadId: string, turn?: { botId: string; message: string; fresh?: boolean }): HostPrompt {
      const seen = new Set<string>();
      const unique = sections.map((section) => {
        let id = section.id;
        for (let n = 2; seen.has(id); n++) id = `${section.id}-${n}`;
        seen.add(id);
        return { id, label: section.label || section.id, text: section.text, volatile: VOLATILE_SECTION_IDS.has(section.id) };
      });
      // The server's sections say some rules in two places; each is kept where it is first said.
      const said = new Set<string>();
      const whose = turn?.botId ?? botOf.get(threadId) ?? ""; if (turn) { if (leavesBotToIt(turn.message)) leftToIt.add(threadId); else leftToIt.delete(threadId); }
      const leavesCommandsRunning = Boolean(deps.jobs?.supported(whose) && deps.jobs.folder(whose, threadId));
      const stable: PromptPart[] = withoutRepeats([...unique.filter((part) => !part.volatile).map((part) => longCommandsPart(part, leavesCommandsRunning)), ...ruleParts({ ...(deps.askTool ? { askTool: deps.askTool(whose) } : {}), ownInstall: deps.ownInstall?.() === true })], said);
      const openQuestions = eventLog(threadId).state().openQuestions.length;
      const shortTerm = memory.get(threadId, clock.now());
      const goal = goals.current(threadId);
      // The engine reports its whole context; the slab measures what varies, so what every call carries comes off.
      const varyingTokens = varyingOf(turn?.botId ?? botOf.get(threadId) ?? "", threadId);
      const slab = slabFor(varyingTokens);
      let recalled = "";
      if (turn && deps.memorySources && deps.recalls?.() !== false) {
        const doing = goal?.items.find((item) => item.status === "doing") ?? goal?.items.find((item) => item.status === "open");
        const got = turnRecall.recall({
          botId: turn.botId, sources: deps.memorySources(turn.botId, threadId), message: turn.message,
          ...(goal ? { goal: `${goal.objective} ${doing?.text ?? ""}` } : {}),
          notes: [...shortTerm.decisions.map((note) => note.text), ...(shortTerm.state ? [shortTerm.state.text] : [])],
          slab, delivered: turnRecall.held(threadId, turn.fresh), now: clock.now(),
        });
        turnRecall.offer(threadId, got.delivered);
        recalled = got.text;
      }
      const volatile: PromptPart[] = [
        ...withoutRepeats(unique.filter((part) => part.volatile), said),
        { id: "core-recall", label: "Recalled from memory", text: recalled },
        { id: "core-memory", label: "Working memory", text: shortTermPart(shortTerm, { openQuestions }) },
        { id: "core-goal", label: "Goal", text: goalPart(goal) },
      ];
      const composed = compose({ stable, volatile });
      if (!composed.ok) throw new Error(`prompt could not be composed: ${JSON.stringify(composed.problems)}`);
      const rendered = (part: PromptPart): HostSection => {
        const text = `# ${part.label.trim()}\n${part.text.trim()}`;
        return { id: part.id, label: part.label, text, bytes: Buffer.byteLength(text, "utf8") };
      };
      composedFor.set(threadId, { slab, fixedTokens: Math.ceil(composed.stable.length / 4), varyingTokens });
      const kept = [...stable, ...volatile].filter((part) => part.text.trim());
      return { text: [composed.stable, composed.volatile].filter(Boolean).join("\n\n"), sections: kept.map(rendered), stable: composed.stable, volatile: composed.volatile };
    },

    /** What every turn of this bot is sent, for its settings to show: the server's sections, then the
     * harness's own rules. What a turn adds of its own (recall, working memory, the goal) is not here. */
    preview(sections: readonly { id: string; label: string; text: string }[], botId: string, threadId: string): HostSection[] {
      const leavesCommandsRunning = Boolean(deps.jobs?.supported(botId) && deps.jobs.folder(botId, threadId));
      const parts = withoutRepeats([...sections.map((section) => longCommandsPart({ id: section.id, label: section.label || section.id, text: section.text }, leavesCommandsRunning)), ...ruleParts({ ...(deps.askTool ? { askTool: deps.askTool(botId) } : {}), ownInstall: deps.ownInstall?.() === true })]);
      return parts.filter((part) => part.text.trim()).map((part) => ({ id: part.id, label: part.label, text: part.text, bytes: Buffer.byteLength(part.text, "utf8") }));
    },

    /** The prompt of a turn a client started in a room made for them. It carries who the bot is, how it speaks, its
     * owner's rules and who is speaking; it carries no memory, no recall, no working memory, no goal and none of the
     * harness's own rules, whose tools are not there. Nothing is remembered about what was sent. `api`: a conversation
     * opened through the bot's API instead, which keeps every section its fence let through. */
    clientRoomPrompt(sections: readonly { id: string; label: string; text: string }[], api = false): HostPrompt {
      const kept: PromptPart[] = sections.filter((section) => api || CLIENT_ROOM_KEEPS.has(section.id)).map((section) => ({ id: section.id, label: section.label || section.id, text: section.text }));
      const stable = [...kept, ...(api ? apiCallParts() : clientRoomParts())];
      const composed = compose({ stable, volatile: [] });
      if (!composed.ok) throw new Error(`prompt could not be composed: ${JSON.stringify(composed.problems)}`);
      return {
        text: composed.stable, stable: composed.stable, volatile: "",
        sections: stable.filter((part) => part.text.trim()).map((part) => {
          const text = `# ${part.label.trim()}\n${part.text.trim()}`;
          return { id: part.id, label: part.label, text, bytes: Buffer.byteLength(text, "utf8") };
        }),
      };
    },

    /** One of the harness's own tools, called by the bot in this conversation. */
    tool(botId: string, threadId: string, name: string, input: unknown): { text: string; isError?: boolean } {
      if (GOAL_TOOL_NAMES.has(name)) return this.goalTool(botId, threadId, name, input);
      if (JOB_TOOLS.some((tool) => tool.name === name)) return jobTool(botId, threadId, name, input);
      if (DELEGATED_TOOL_NAMES.has(name)) {
        const result = runDelegatedTool(name, input, deps.handed?.(threadId) === true);
        const turn = live.get(threadId);
        if (result.outcome && turn) { typed.set(threadId, { turnId: turn.turnId, outcome: result.outcome }); reported.set(threadId, result.outcome); }
        return { text: result.text, ...(result.isError ? { isError: true } : {}) };
      }
      if (name === NOTE_TOOL.name) return runNoteTool(input, { store: memory, conversationId: threadId, now: clock.now() });
      if (name === THING_TOOL.name && deps.memoryOn && !deps.memoryOn(botId)) return { text: "Memory is switched off for this bot, so nothing was kept.", isError: true };
      if (name === THING_TOOL.name && deps.memorySources && deps.writeMemory) {
        const write = deps.writeMemory, sources = deps.memorySources(botId, threadId);
        return runThingTool(input, {
          known: thingsIn(sources), files: thingFiles(sources),
          today: today(),
          write: (path, text) => write(botId, threadId, path, text),
        });
      }
      if (name === SOUL_TOOL.name && deps.soul) {
        const soul = deps.soul;
        const result = runSoulTool(input, {
          current: soul.read(botId), mode: soul.mode(botId), goalOpen: Boolean(goals.current(threadId)), now: clock.now(),
          ...(soulChanges[botId] !== undefined ? { lastSelfChangeAt: soulChanges[botId] } : {}),
          afterOutsideText: live.get(threadId)?.readOutside === true,
          apply: (text, reason, ask) => soul.apply(botId, threadId, text, reason, ask),
        });
        if (result.changed) {
          soulChanges[botId] = clock.now();
          fs.writeAtomic(soulPath, JSON.stringify({ version: 1, changedAt: soulChanges }));
        }
        return { text: result.text, ...(result.isError ? { isError: true } : {}) };
      }
      return { text: `Unknown tool ${name}.`, isError: true };
    },

    /** Whether a bot has work under way that the host will carry on by itself: a goal that is running or waiting on
     * an answer, not one that is paused or done. What such a bot is using is not idle because no step is running. */
    holdsWork(botId: string): boolean {
      return goals.all().some((goal) => goal.botId === botId && goal.status === "active");
    },

    /** What the engine's context holds in a conversation, the slab that size falls in, and the memory that slab allows. */
    contextOf(threadId: string): { tokens: number; varyingTokens: number; slab: number; memoryChars: number } {
      const tokens = context.get(threadId)?.tokens ?? 0;
      const varyingTokens = varyingOf(botOf.get(threadId) ?? "", threadId);
      const slab = slabFor(varyingTokens);
      return { tokens, varyingTokens, slab, memoryChars: memoryBudget(slab, 2) };
    },

    /** The conversation's short-term memory as the next turn will carry it. */
    workingMemory(threadId: string): string {
      return shortTermPart(memory.get(threadId, clock.now()), { openQuestions: eventLog(threadId).state().openQuestions.length });
    },

    goalTool(botId: string, threadId: string, name: string, input: unknown): ToolResult {
      const result = runGoalTool(name, input, { store: goals, conversationId: threadId, botId, now: clock.now(), newId });
      const turn = live.get(threadId);
      if (result.changed) {
        show(result.changed);
        if (turn) turn.itemsChanged = true;
        const changed = result.changed;
        // The goal is already saved: a log line that cannot be written must not make the bot's call look failed.
        attempt("logging the goal's change", threadId, () => void eventLog(threadId).append(writer, { type: "goal.changed", goalId: changed.id, status: changed.status }));
      }
      return result;
    },

    onEvent(event: HostEvent, botId: string): void {
      if (!deps.knows(botId)) return;
      botOf.set(event.threadId, botId);
      try {
        if (event.type === "turn.started" && event.turnId) {
          const token = starting.get(event.threadId);
          starting.delete(event.threadId);
          turnRecall.started(event.threadId);
          // A turn the host did not start has begun: the person wrote again. A reminder of a promise still waiting to
          // go out would only talk over what they have now asked for.
          const waiting = pending.get(event.threadId);
          if (!token && waiting?.purpose === "promise_nudge") { pending.delete(event.threadId); governor.cancel(waiting); }
          if (!token) arrivalSteps.delete(event.threadId);
          const back = goals.current(event.threadId); if (back?.waitingOn?.kind === "teammate") save(setWaiting(back, undefined, clock.now()));
          reported.delete(event.threadId);
          live.set(event.threadId, { turnId: event.turnId, botId, toolsStarted: 0, toolsFinished: 0, readOutside: false, reply: createHash("sha256"), replied: false, itemsChanged: false, continuation: token?.purpose === "goal_continuation", asks: new Map(), expired: new Set(), said: 0, tail: "", arranged: false, ...(token ? { token } : {}) });
          eventLog(event.threadId).append(writer, { type: "turn.started", turnId: event.turnId, purpose: token?.purpose ?? "person_turn" });
          const held = composedFor.get(event.threadId);
          if (held) eventLog(event.threadId).append(writer, { type: "context.composed", turnId: event.turnId, ...held });
          return;
        }
        if (event.type === "thread.token-usage.updated") {
          if (typeof event.contextTokens === "number" && event.contextTokens >= 0) {
            context.set(event.threadId, { tokens: event.contextTokens, ...(typeof event.contextWindow === "number" ? { window: event.contextWindow } : {}) });
            noteFloor(botId, event.threadId, event.contextTokens);
          }
          return;
        }
        if (event.type === "context.compacted") {
          // The engine folded its history into a summary: what was recalled before is no longer in its view.
          turnRecall.forget(event.threadId);
          context.delete(event.threadId);
          return;
        }
        const turn = live.get(event.threadId);
        if (!turn) return;
        if (event.type === "item.started" && event.itemType === "tool") {
          turn.toolsStarted += 1;
          if (event.title && arrangesLaterWork(event.title)) turn.arranged = true;
          if (bringsInOutsideText(event.title ?? "")) turn.readOutside = true;
          eventLog(event.threadId).append(writer, { type: "tool.started", turnId: turn.turnId, callId: event.itemId ?? `call-${turn.toolsStarted}`, tool: event.title ?? "tool" });
        } else if (event.type === "item.completed" && event.itemType === "tool") {
          turn.toolsFinished += 1;
          eventLog(event.threadId).append(writer, { type: "tool.finished", turnId: turn.turnId, callId: event.itemId ?? `call-${turn.toolsFinished}`, ok: event.ok !== false });
        } else if (event.type === "item.completed" && event.itemType === "assistant_text" && event.text?.trim()) {
          turn.reply.update(event.text);
          turn.replied = true;
          turn.said += event.text.length;
          turn.tail = event.text.slice(-PROMISE_MAX_CHARS);
        } else if (event.type === "request.opened") {
          onAsked(event, turn);
        } else if (event.type === "request.resolved") {
          onAnswered(event, turn);
        } else if (event.type === "turn.completed") {
          turnRecall.ended(event.threadId, event.ok !== false || turn.replied || turn.toolsStarted > 0); onTurnCompleted(event, turn);
        }
      } catch (error) {
        log(`core host: ${event.type} on ${event.threadId} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    },

    /** Asks the usage governor for a client's turn in a client room. On "go" the next turn to start in that conversation is
     * counted against the room's daily budget; `release` gives the admission back if the turn never starts. */
    /** The governor's door for work the app does for a bot that nobody is waiting for: its memory upkeep, a review of
     * its skills. Held when the day's background budget is used, the provider's allowance is nearly used, or a limit
     * was just met. */
    background(botId: string, purpose: "memory_upkeep" | "skill_review"): BackgroundGate {
      return {
        admit: () => governor.admit({ purpose, botId, conversationId: "background", ...allowance(botId) }),
        record: (token, usage) => void attempt("recording background use", "background", () => void governor.record(token, usage, deps.engineOf?.(botId, "background") ?? { name: "unknown", model: "unknown" })),
        cancel: (token) => governor.cancel(token),
      };
    },

    admitClientTurn(botId: string, threadId: string): { ok: true; release(): void } | { ok: false; detail: string } {
      const admission = governor.admit({ purpose: "client_turn", botId, conversationId: threadId, ...allowance(botId) });
      if (admission.kind !== "go") return { ok: false, detail: admission.detail };
      const stale = starting.get(threadId);
      if (stale?.purpose === "client_turn") governor.cancel(stale);
      starting.set(threadId, admission.token);
      return { ok: true, release: () => { if (starting.get(threadId) === admission.token) { starting.delete(threadId); governor.cancel(admission.token); } } };
    },

    /** Where a question from delegated work goes, for a bot on this harness: its waiting requester, the person, or parked.
     * It is never answered for anyone. Undefined for any other bot, which keeps the server's rule. */
    routeDelegated(facts: DelegatedQuestionFacts): Destination["to"] | undefined {
      if (!deps.knows(facts.botId)) return undefined;
      const now = clock.now();
      const history = asked.get(facts.assignmentId) ?? { at: [] };
      const at = [...history.at.filter((time) => now - time <= REPEAT_WINDOW_MS), now];
      const to = routeQuestion({
        assignmentId: facts.assignmentId, question: facts.question, personOnly: false, sensitiveCardRaised: false,
        reply: facts.oneWay ? "none" : "result",
        requester: { waiting: facts.requesterDecides, mayDecide: facts.requesterDecides },
        ...(facts.personThreadId ? { personConversationId: facts.personThreadId } : {}),
      }, { ...(history.lastQuestion !== undefined ? { lastQuestion: history.lastQuestion } : {}), admittedAt: at }, now);
      asked.set(facts.assignmentId, { lastQuestion: facts.question, at });
      if (asked.size > 2_000) asked.delete(asked.keys().next().value!);
      log(`core host: question from ${facts.assignmentId} goes to ${to.to}${to.to === "person" ? ` (${to.why})` : to.to === "parked" ? ` (${to.reason})` : ""}`);
      return to.to;
    },

    /** The person asked for their message to be worked as a goal. The goal opens with their words as its objective and no
     * items; the bot writes the list. With a goal already running the message is an ordinary one, and nothing opens. */
    openForPerson(botId: string, threadId: string, objective: string): GoalResult | null {
      if (!deps.knows(botId)) return null;
      const result = openGoal(goals.current(threadId), { conversationId: threadId, botId, objective, doneWhen: "", items: [], origin: "person" }, clock.now(), newId);
      if (!result.ok) return result;
      save(result.goal);
      attempt("logging the goal's opening", threadId, () => void eventLog(threadId).append(writer, { type: "goal.changed", goalId: result.goal.id, status: result.goal.status, by: "person" }));
      return result;
    },

    /** The people and things a reading of the person's conversations found, kept where each conversation keeps them. */
    keepCapturedThings: (botId: string, answer: unknown, said: readonly { from: number; threadId: string; person: string }[]): number => keeper.keepCaptured(botId, answer, said),
    /** A skill the bot just learned, added to what it knows of each thing the skill speaks of. */
    linkSkill: (botId: string, threadId: string, name: string, text: string): number => keeper.linkSkill(botId, threadId, name, text),

    /**
     * A bot's running step made a change that loads only in a new one (a connection added, a server restarted). True
     * when the host will start that next step by itself once this one ends, so the bot need not ask the person to
     * write; false when it will not: no step is running there, the conversation is one the host never continues on its
     * own say, it has already done so twice since the person last wrote, or the day's budget would refuse the step.
     */
    arrival(botId: string, threadId: string, what: string): boolean {
      if (!deps.knows(botId) || live.get(threadId)?.botId !== botId || deps.mayNudge?.(botId, threadId) === false) return false;
      const goal = goals.current(threadId);
      if (goal?.status === "paused") return false;
      if (!goal && !mayContinue(arrivalSteps.get(threadId) ?? 0)) return false;
      const admission = governor.admit({ purpose: "tools_arrived", botId, conversationId: threadId, ...allowance(botId) });
      if (admission.kind !== "go") return false;
      governor.cancel(admission.token);
      arrived.set(threadId, arrivals(arrived.get(threadId) ?? [], what));
      return true;
    },

    /** Ends the goal open in a conversation as the person's Stop does: for a routine's run that was stopped or ran out
     * of time. */
    stopGoalIn(threadId: string): void {
      const goal = goals.current(threadId);
      if (goal) this.person(goal.id, "stop");
    },
    /** The step a goal was opened for never began: the goal waits on its card with why, never "working" with nothing running. */
    neverBegan(threadId: string, why: string): void {
      const goal = goals.current(threadId);
      if (goal?.status === "active" && !live.has(threadId)) pause(goal, "engine", `The step could not start: ${why}`, { code: "start-failed", error: why });
    },

    /** A routine's run that is a goal: opened in the routine's words, for the bot to write the list. The run is told
     * of every change through the goal's card. Null for a bot that is not on the harness. */
    openForRoutine(botId: string, threadId: string, objective: string, runId: string): GoalResult | null {
      if (!deps.knows(botId)) return null;
      const result = openGoal(goals.current(threadId), { conversationId: threadId, botId, objective, doneWhen: "", items: [], origin: "routine", runId }, clock.now(), newId);
      if (!result.ok) return result;
      save(result.goal);
      attempt("logging the goal's opening", threadId, () => void eventLog(threadId).append(writer, { type: "goal.changed", goalId: result.goal.id, status: result.goal.status }));
      return result;
    },

    /** The person's Pause, Resume and Stop, and their own edits to the list. Answers with the goal as it then stands:
     * a resume the usage governor refuses leaves it paused, with the governor's reason. */
    person(goalId: string, action: "pause" | "resume" | "stop" | { add?: string[]; cancel?: string[] }): GoalResult | { ok: false; error: "unknown-goal"; message: string } {
      const goal = goals.get(goalId);
      if (!goal) return { ok: false, error: "unknown-goal", message: "There is no such goal." };
      const now = clock.now();
      const result = action === "pause" ? pauseGoal(goal, "person", "Paused by the person.", now)
        : action === "resume" ? resumeGoal(goal, now)
        : action === "stop" ? stopGoal(goal, now)
        : editItems(goal, { add: (action.add ?? []).map((text) => ({ text })), cancel: action.cancel ?? [] }, now);
      if (!result.ok) return result;
      save(result.goal);
      attempt("logging the person's change", goal.conversationId, () => void eventLog(goal.conversationId).append(writer, { type: "goal.changed", goalId, status: result.goal.status, by: "person" }));
      if (action === "stop" && jobs) {
        for (const job of jobs.running(goal.conversationId)) quiet.add(job.id);
        wakes.delete(goal.conversationId);
        arrived.delete(goal.conversationId);
        attempt("stopping the goal's jobs", goal.conversationId, () => jobs.killFor(goal.conversationId));
      }
      if (action === "resume") {
        let resumed = goals.get(goalId) ?? result.goal;
        // The command it waited on ended while it was paused: there is nothing left to wait for.
        if ((resumed.waitingOn?.kind === "job" && !jobs?.running(goal.conversationId).length) || (resumed.waitingOn?.kind === "teammate" && !deps.awaitsTeammates?.(resumed.botId, goal.conversationId))) {
          resumed = setWaiting(resumed, undefined, now);
          save(resumed);
        }
        if (resumed.status === "active") continueGoal(resumed);
      }
      return { ...result, goal: goals.get(goalId) ?? result.goal };
    },

    outcomeOf(threadId: string, turnId: string): TurnOutcome | undefined {
      return eventLog(threadId).state().outcomes[turnId];
    },
  };
}

export type CoreHost = ReturnType<typeof createCoreHost>;
