// Copyright (c) 2026 the Perseva authors.

export type WaitingOn = "person" | "teammate" | "job" | "sign-in" | "approval";

export type FailureKind = "engine" | "limit" | "restart" | "timeout" | "tool" | "no-reply" | "internal";

export type StoppedBy = "person" | "budget" | "governor" | "no-progress";

/** How a turn ended. Every admitted turn settles in exactly one of these; there is no ending without a reason. */
export type TurnOutcome =
  | { kind: "replied"; messageId: string }
  | { kind: "silent_by_design"; why: string }
  | { kind: "waiting"; on: WaitingOn; ref: string }
  | { kind: "failed"; failure: FailureKind; detail: string }
  | { kind: "stopped"; by: StoppedBy; detail: string };

/** What an engine reported when its turn ended, before the harness decides the outcome. */
export interface EngineEnding {
  /** Text the engine produced for the person, already delivered or ready to deliver. */
  replyMessageId?: string;
  /** The engine's own stop reason, when it gives one. */
  stopReason?: "end_turn" | "max_tokens" | "tool_use" | "refusal" | "interrupted" | "error";
  errorDetail?: string;
  limitReached?: boolean;
  /** Tool calls the engine started and did not finish. */
  unfinishedToolCalls: number;
}

export interface SettleFacts {
  ending: EngineEnding;
  /** Set by the harness when it stopped the turn itself. */
  stoppedBy?: { by: StoppedBy; detail: string };
  /** A typed wait the turn opened and left open (a question, a hand-off that resumes it, a job). */
  openWait?: { on: WaitingOn; ref: string };
  /** The turn was admitted as one that may end without a reply (a routine with nothing new). */
  mayBeSilent?: { why: string };
}

/** Decides the outcome from typed facts only; no reply text is read. */
export function settle(facts: SettleFacts): TurnOutcome {
  const { ending } = facts;
  if (facts.stoppedBy) return { kind: "stopped", ...facts.stoppedBy };
  if (ending.limitReached) return { kind: "failed", failure: "limit", detail: ending.errorDetail?.trim() || "The engine reached its usage limit." };
  if (ending.stopReason === "error") return { kind: "failed", failure: "engine", detail: ending.errorDetail?.trim() || "The engine reported an error." };
  if (ending.stopReason === "interrupted") return { kind: "failed", failure: "engine", detail: "The engine was interrupted before it finished." };
  if (ending.unfinishedToolCalls > 0) return { kind: "failed", failure: "tool", detail: `${ending.unfinishedToolCalls} tool call(s) did not finish.` };
  if (facts.openWait) return { kind: "waiting", ...facts.openWait };
  if (ending.replyMessageId?.trim()) return { kind: "replied", messageId: ending.replyMessageId };
  if (facts.mayBeSilent) return { kind: "silent_by_design", why: facts.mayBeSilent.why };
  return { kind: "failed", failure: "no-reply", detail: "The turn ended without a reply." };
}
