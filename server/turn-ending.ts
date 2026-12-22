// Every turn that ends gets one reason from a short list, worked out from typed facts and never from what was said.
// A turn the engine called done with nothing to show for it is "unknown": it is not taken for a normal ending.
// Nothing an engine or a provider wrote is copied here; its stop word is matched against the ones this file knows.

/** What the engine's own stop word comes to. */
export type EngineStop = "normal" | "cut-short" | "refused" | "interrupted" | "limit" | "sign-in" | "setup" | "error" | "none" | "unrecognised";

export type TurnEndingReason =
  /** It ended as a turn should. */
  | "finished"
  /** Somebody pressed Stop. */
  | "person"
  /** The app stopped it for a reason of its own, which it recorded. */
  | "app"
  /** A usage limit refused it. */
  | "limit"
  /** The engine needs signing in or setting up. */
  | "sign-in"
  | "setup"
  /** The provider's own rules stopped it. */
  | "refused"
  /** It ran out of room to answer. */
  | "cut-short"
  /** Nothing came from the engine for too long. */
  | "stalled"
  /** It spent its step budget and its work carries on in the next turn. */
  | "budget"
  /** It is waiting for something it left open: a computer in use, a question. */
  | "waiting"
  /** The engine failed. */
  | "failed"
  /** Called done, with no reply, no work and nothing that explains it. */
  | "unknown";

export interface TurnEnding {
  reason: TurnEndingReason;
  engine: EngineStop;
  /** Worth a look by whoever maintains the app: an ending nobody chose and nothing expected. */
  look: boolean;
}

export interface TurnEndingFacts {
  ok: boolean;
  stopReason?: string | null;
  stoppedByPerson?: boolean;
  /** The app stopped the turn itself and said why. */
  stoppedByApp?: boolean;
  limit?: boolean;
  signedOut?: boolean;
  setup?: boolean;
  stalled?: boolean;
  /** The step budget ran out and the turn handed its work on. */
  handedOn?: boolean;
  /** The turn left something open that resumes it. */
  waiting?: boolean;
  /** The bot said something to the person in this turn. */
  replied?: boolean;
  /** Tool calls the turn made. */
  toolCalls?: number;
  /** A turn that may end with nothing to say: a routine that found nothing new, a turn the app ran for itself. */
  maySaySilent?: boolean;
}

const STOPS: Record<string, EngineStop> = {
  end_turn: "normal", stop: "normal", completed: "normal", stop_sequence: "normal", tool_use: "normal", tool_calls: "normal",
  max_tokens: "cut-short", length: "cut-short", max_output_tokens: "cut-short", model_context_window_exceeded: "cut-short", max_turn_requests: "cut-short", incomplete_action: "cut-short",
  refusal: "refused", content_filter: "refused", safety: "refused", provider_safety: "refused",
  interrupted: "interrupted", cancelled: "interrupted",
  quota: "limit",
  auth_required: "sign-in",
  setup_required: "setup", update_required: "setup",
  error: "error", failed: "error", rpc_error: "error", tool_error: "error", exit_before_result: "error", spawn_error: "error", error_during_execution: "error", empty_turn: "error",
};

export function engineStop(stopReason: string | null | undefined): EngineStop {
  const word = stopReason?.trim().toLowerCase();
  if (!word) return "none";
  return Object.hasOwn(STOPS, word) ? STOPS[word]! : "unrecognised";
}

const LOOK: ReadonlySet<TurnEndingReason> = new Set(["refused", "cut-short", "stalled", "failed", "unknown"]);

export function turnEnding(facts: TurnEndingFacts): TurnEnding {
  const engine = engineStop(facts.stopReason);
  const ended = (reason: TurnEndingReason): TurnEnding => ({ reason, engine, look: LOOK.has(reason) });
  if (facts.stoppedByPerson) return ended("person");
  if (facts.stoppedByApp) return ended("app");
  if (facts.limit || engine === "limit") return ended("limit");
  if (facts.signedOut || engine === "sign-in") return ended("sign-in");
  if (facts.setup || engine === "setup") return ended("setup");
  if (facts.stalled) return ended("stalled");
  if (facts.handedOn) return ended("budget");
  if (facts.waiting) return ended("waiting");
  if (engine === "refused") return ended("refused");
  if (engine === "cut-short") return ended("cut-short");
  // An interruption nobody here asked for is a failure, not a choice, whatever the engine said of the turn as a whole.
  if (!facts.ok || engine === "interrupted" || engine === "error") return ended("failed");
  if (facts.replied || (facts.toolCalls ?? 0) > 0 || facts.maySaySilent) return ended("finished");
  return ended("unknown");
}

/** One line for the server's log: the reason and the engine's stop class, and nothing a person or a provider wrote. */
export function turnEndingLine(ending: TurnEnding, turn: { threadId: string; turnId?: string }): string {
  return `turn-ending reason=${ending.reason} engine=${ending.engine} look=${ending.look} thread=${turn.threadId}${turn.turnId ? ` turn=${turn.turnId}` : ""}`;
}
