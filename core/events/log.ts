// Copyright (c) 2026 the Perseva authors.
import type { ClockPort, FsPort } from "../ports.ts";
import type { TurnOutcome } from "../turn/outcome.ts";

export type ConversationEvent =
  | { type: "message.admitted"; turnId: string; messageId: string; from: "person" | "host" | "teammate" | "client" }
  | { type: "turn.started"; turnId: string; purpose: string }
  | { type: "context.composed"; turnId: string; slab: number; fixedTokens: number; varyingTokens: number }
  | { type: "tool.started"; turnId: string; callId: string; tool: string }
  | { type: "tool.finished"; turnId: string; callId: string; ok: boolean }
  | { type: "question.opened"; turnId: string; questionId: string }
  | { type: "question.answered"; questionId: string; status: "answered" | "skipped" | "timed_out" | "undelivered" }
  | { type: "goal.changed"; goalId: string; status: string; by?: "person" }
  | { type: "turn.settled"; turnId: string; outcome: TurnOutcome }
  /** A settled turn whose reply ended on a promise of later work with nothing arranged to keep it. */
  | { type: "turn.promised"; turnId: string };

export type StoredEvent = ConversationEvent & { seq: number; at: number; writer: string };

/** The first line of a trimmed log: everything before it, folded into the state it left. Its `seq` is the last one folded. */
interface Trimmed { type: "log.trimmed"; seq: number; at: number; state: ConversationState }

/** A log longer than this is trimmed to its newest TRIM_KEEP events, behind one line that carries the state so far. */
export const TRIM_ABOVE = 5_000;
export const TRIM_KEEP = 1_000;
/** Outcomes kept through a trim: the newest turns'. An older turn's outcome is no longer answered. */
export const OUTCOMES_KEPT = 500;

export class WriterFenced extends Error {
  readonly holder: string | null;
  constructor(holder: string | null) {
    super(holder ? `the conversation is being written by ${holder}` : "no writer holds the conversation");
    this.name = "WriterFenced";
    this.holder = holder;
  }
}

export interface ConversationState {
  lastSeq: number;
  /** Turns that started and have not settled. */
  openTurns: string[];
  openToolCalls: Record<string, string[]>;
  openQuestions: string[];
  outcomes: Record<string, TurnOutcome>;
}

const emptyState = (): ConversationState => ({ lastSeq: 0, openTurns: [], openToolCalls: {}, openQuestions: [], outcomes: {} });

export function reduce(state: ConversationState, event: StoredEvent): ConversationState {
  const next: ConversationState = {
    lastSeq: event.seq,
    openTurns: [...state.openTurns],
    openToolCalls: { ...state.openToolCalls },
    openQuestions: [...state.openQuestions],
    outcomes: { ...state.outcomes },
  };
  switch (event.type) {
    case "turn.started":
      if (!next.openTurns.includes(event.turnId)) next.openTurns.push(event.turnId);
      break;
    case "tool.started":
      next.openToolCalls[event.turnId] = [...(next.openToolCalls[event.turnId] ?? []), event.callId];
      break;
    case "tool.finished":
      next.openToolCalls[event.turnId] = (next.openToolCalls[event.turnId] ?? []).filter((id) => id !== event.callId);
      break;
    case "question.opened":
      next.openQuestions.push(event.questionId);
      break;
    case "question.answered":
      next.openQuestions = next.openQuestions.filter((id) => id !== event.questionId);
      break;
    case "turn.settled":
      next.openTurns = next.openTurns.filter((id) => id !== event.turnId);
      delete next.openToolCalls[event.turnId];
      next.outcomes[event.turnId] = event.outcome;
      break;
    case "message.admitted":
    case "context.composed":
    case "goal.changed":
      break;
  }
  return next;
}

export interface EventLog {
  /** Takes the single writer claim; refused while another writer holds it. */
  claim(writer: string): void;
  release(writer: string): void;
  append(writer: string, event: ConversationEvent): StoredEvent;
  events(): readonly StoredEvent[];
  state(): ConversationState;
  /** After a restart: settles every turn left open as failed by restart, exactly once each, and closes the questions
   * those turns left open: a question lives inside its turn. Returns the turns it settled. */
  recover(writer: string): string[];
}

function parse(text: string | null): { base: ConversationState; header: string; events: StoredEvent[]; lost: boolean } {
  let base = emptyState();
  let header = "";
  const events: StoredEvent[] = [];
  if (!text) return { base, header, events, lost: false };
  let first = true;
  const all = text.split("\n").filter((line) => line.trim());
  // The log is readable up to its first line that is not the next event. Lines after that one are lost with it.
  let read = 0;
  for (const line of all) {
    try {
      const event = JSON.parse(line) as StoredEvent | Trimmed;
      if (first && event.type === "log.trimmed" && typeof event.seq === "number" && event.state && event.state.lastSeq === event.seq) {
        base = event.state;
        header = line + "\n";
        first = false;
        read++;
        continue;
      }
      first = false;
      if (typeof event.seq !== "number" || event.seq !== base.lastSeq + events.length + 1 || event.type === "log.trimmed") break;
      events.push(event);
    } catch {
      // A line cut short by a crash ends the readable log; what was acknowledged before it stands.
      break;
    }
    read++;
  }
  return { base, header, events, lost: all.length - read > 1 };
}

function withNewestOutcomes(state: ConversationState): ConversationState {
  const ids = Object.keys(state.outcomes);
  if (ids.length <= OUTCOMES_KEPT) return state;
  return { ...state, outcomes: Object.fromEntries(ids.slice(-OUTCOMES_KEPT).map((id) => [id, state.outcomes[id]!])) };
}

const lines = (events: readonly StoredEvent[]): string => events.map((event) => JSON.stringify(event) + "\n").join("");
const trimmedLine = (state: ConversationState, at: number): string =>
  JSON.stringify({ type: "log.trimmed", seq: state.lastSeq, at, state } satisfies Trimmed) + "\n";

export function openEventLog(deps: { fs: FsPort; clock: ClockPort; path: string; trimAbove?: number; trimKeep?: number }): EventLog {
  const { fs, clock, path } = deps;
  const trimAbove = deps.trimAbove ?? TRIM_ABOVE;
  const trimKeep = Math.min(deps.trimKeep ?? TRIM_KEEP, trimAbove);
  const raw = fs.readText(path);
  const read = parse(raw);
  let base = read.base;
  let stored = read.events;
  const clean = read.header + lines(stored);
  if (raw !== null && raw !== clean) {
    // One unreadable last line is a write a crash cut short. More than that is damage: the file is kept as it was, beside the log.
    if (read.lost) fs.writeAtomic(`${path}.unreadable`, raw);
    fs.writeAtomic(path, clean);
  }
  let current = stored.reduce(reduce, base);
  let holder: string | null = null;

  /** Folds the oldest events into the first line. A trim that cannot be written is tried again at a later append. */
  const trim = (): void => {
    if (stored.length <= trimAbove) return;
    const cut = stored.length - trimKeep;
    const folded = withNewestOutcomes(stored.slice(0, cut).reduce(reduce, base));
    const kept = stored.slice(cut);
    try {
      fs.writeAtomic(path, trimmedLine(folded, clock.now()) + lines(kept));
    } catch {
      return;
    }
    base = folded;
    stored = kept;
    current = stored.reduce(reduce, base);
  };

  const append = (writer: string, event: ConversationEvent): StoredEvent => {
    if (holder !== writer) throw new WriterFenced(holder);
    const record = { ...event, seq: current.lastSeq + 1, at: clock.now(), writer } as StoredEvent;
    fs.appendText(path, JSON.stringify(record) + "\n");
    stored.push(record);
    current = reduce(current, record);
    trim();
    return record;
  };

  return {
    claim(writer) {
      if (holder !== null && holder !== writer) throw new WriterFenced(holder);
      holder = writer;
    },
    release(writer) {
      if (holder === writer) holder = null;
    },
    append,
    events: () => stored,
    state: () => current,
    recover(writer) {
      const open = [...current.openTurns];
      for (const turnId of open) {
        append(writer, { type: "turn.settled", turnId, outcome: { kind: "failed", failure: "restart", detail: "The app restarted while this turn was running." } });
      }
      const questions = current.openQuestions;
      for (const questionId of questions) append(writer, { type: "question.answered", questionId, status: "skipped" });
      return open;
    },
  };
}
