// Copyright (c) 2026 the Perseva authors.
import type { Goal } from "../../core/goals/goal.ts";
import type { MemorySource } from "../../core/memory/recall.ts";
import type { ClockPort, FsPort } from "../../core/ports.ts";
import type { SoulMode } from "../../core/soul/soul.ts";
import type { GovernorCaps } from "../../core/usage/governor.ts";
import type { JobPorts } from "./jobs.ts";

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
  | { type: "session.started"; rebuilt?: boolean }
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
  /** `onDispatchError`: the start was accepted and its setup failed afterwards (a usage limit, a place that could not be claimed). */
  startTurn(botId: string, text: string, opts: { threadId: string; cardContinuation: true; onDispatchError?(message: string): void }): Promise<unknown>;
  canStart(botId: string, threadId: string): boolean;
  caps(): GovernorCaps;
  /** The bot's long-term memory files, for recall. Absent: nothing is recalled. */
  /** What a bot's memory files hold, for a turn in the conversation named: on a team, that conversation's own layer
   * and the team's. With no conversation named, the bot's own files. */
  memorySources?(botId: string, threadId?: string): MemorySource[];
  recalls?(): boolean; // whether a turn is given what those files say about its message (absent: it is); the bot's tools read them either way
  /** Whether a text names something the person asked to have forgotten: recall and kept notes leave it out. */
  forgotten?(text: string): boolean;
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
  /** Whether a routine or reminder started the turn now beginning in a conversation. Absent: none did. */
  scheduled?(threadId: string): boolean;
  /** Whether this bot has handed work out from this conversation whose result will come back and start it again. */
  awaitsTeammates?(botId: string, threadId: string): boolean;
  /** Whether the conversation's turn is held on a card the person has yet to answer, and runs again when they do. */
  awaitsCard?(botId: string, threadId: string): boolean;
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
