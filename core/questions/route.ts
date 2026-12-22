// Copyright (c) 2026 the Perseva authors.

export const REPEAT_WINDOW_MS = 60_000;
export const REPEAT_MAX_ADMISSIONS = 5;
export const DEFAULT_WAIT_MS = 30 * 60_000;

/** A question raised by delegated or unattended work. Every field is a typed fact; no reply text is parsed. */
export interface DelegatedQuestion {
  assignmentId: string;
  question: string;
  /** The bot's own statement that only the person can answer. The host may force it on, never off. */
  personOnly: boolean;
  /** A credential, sign-in or payment card was raised in the same turn. */
  sensitiveCardRaised: boolean;
  /** "none" is a one-way notice: nothing waits for its result. */
  reply: "result" | "none";
  requester: { waiting: boolean; mayDecide: boolean };
  /** The conversation of the person the work traces back to, when there is one. */
  personConversationId?: string;
}

export interface AssignmentHistory {
  lastQuestion?: string;
  /** When this assignment was admitted to run, oldest first. */
  admittedAt: readonly number[];
}

export type Destination =
  | { to: "requester" }
  | { to: "person"; conversationId: string; why: "person-only" | "one-way" | "requester-cannot-decide" | "asked-twice" }
  | { to: "parked"; reason: "no-person" | "repeating" };

const normal = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Where a question goes. There are three destinations and no fourth: nothing here answers a question, with a default or
 * with nothing, on anyone's behalf.
 */
export function routeQuestion(question: DelegatedQuestion, history: AssignmentHistory, now: number): Destination {
  const recent = history.admittedAt.filter((at) => now - at <= REPEAT_WINDOW_MS).length;
  if (recent > REPEAT_MAX_ADMISSIONS) return { to: "parked", reason: "repeating" };

  const person = question.personConversationId;
  const toPerson = (why: Extract<Destination, { to: "person" }>["why"]): Destination =>
    person ? { to: "person", conversationId: person, why } : { to: "parked", reason: why === "asked-twice" ? "repeating" : "no-person" };

  if (history.lastQuestion !== undefined && normal(history.lastQuestion) === normal(question.question)) return toPerson("asked-twice");
  if (question.personOnly || question.sensitiveCardRaised) return toPerson("person-only");
  if (question.reply === "none") return toPerson("one-way");
  if (question.requester.waiting && question.requester.mayDecide) return { to: "requester" };
  return toPerson("requester-cannot-decide");
}

export type AnswerStatus = "answered" | "skipped" | "timed_out" | "undelivered";

export interface QuestionResult {
  status: AnswerStatus;
  answer?: string;
}

/** What the bot reads back from the question tool. A wait that ends without an answer says so in its first words
 * ("Status: timed_out."), the same words the question tool itself uses (shared/ask-question.ts), and what to do next. */
export function questionResultText(result: QuestionResult): string {
  switch (result.status) {
    case "answered":
      return result.answer?.trim() ? result.answer.trim() : "The person answered without choosing. Use your recommended option if it is reversible; otherwise leave this item open.";
    case "skipped":
      return "Status: skipped. The person skipped this question. Use your recommended option if it is reversible; otherwise leave this item open and carry on with the rest.";
    case "timed_out":
      return "Status: timed_out. No answer yet. Continue with your recommended option if it is reversible; otherwise leave this item open and carry on with the rest. The question stays open for the person.";
    case "undelivered":
      return "Status: undelivered. The question could not be shown to the person. Do not assume an answer. Leave this item open and carry on with the rest.";
  }
}

/** The wait must end before the engine's own limits would, with a margin, so a question never hangs an engine. */
export function waitFor(requestedMs: number | undefined, engineLimitsMs: readonly number[]): number {
  const shortest = Math.min(...engineLimitsMs.filter((ms) => ms > 0), Number.POSITIVE_INFINITY);
  const wanted = requestedMs && requestedMs > 0 ? requestedMs : DEFAULT_WAIT_MS;
  return Number.isFinite(shortest) ? Math.max(1_000, Math.min(wanted, Math.floor(shortest * 0.8))) : wanted;
}
