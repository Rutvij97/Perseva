// Copyright (c) 2026 the Perseva authors.

/** What is going on now in one conversation. The host keeps it, never the engine's own history, so tidying, compaction and an
 * engine restart cannot erase it. */
export interface ShortTerm {
  conversationId: string;
  /** Turns settled in this conversation, for decay. */
  turn: number;
  /** Newest first. */
  decisions: Note[];
  /** The state of the work, replaced each time, never appended. */
  state?: Note;
  updatedAt: number;
}

export interface Note {
  text: string;
  turn: number;
  at: number;
  /** Written in a turn that had read text from outside (a web page, a file someone sent): it may be that text's wish, not the person's. */
  outside?: true;
}

export const DECISIONS_MAX = 10;
export const DECISION_MAX_CHARS = 300;
export const STATE_MAX_CHARS = 800;
export const DECAY_TURNS = 10;
export const DECAY_MS = 48 * 60 * 60_000;
export const PART_MAX_CHARS = 2_000;

export type NoteKind = "decision" | "state";

export type NoteResult =
  | { ok: true; memory: ShortTerm; /** Decisions pushed out by newer ones: they go to the archive, never to nothing. */ leaving: Note[] }
  | { ok: false; message: string };

const clip = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);
const same = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export const emptyShortTerm = (conversationId: string, now: number): ShortTerm => ({ conversationId, turn: 0, decisions: [], updatedAt: now });

export function addNote(memory: ShortTerm, kind: NoteKind, text: string, now: number, outside = false): NoteResult {
  const clean = clip(text, kind === "state" ? STATE_MAX_CHARS : DECISION_MAX_CHARS);
  if (!clean) return { ok: false, message: "A note needs text." };
  const note: Note = { text: clean, turn: memory.turn, at: now, ...(outside ? { outside: true as const } : {}) };
  if (kind === "state") return { ok: true, memory: { ...memory, state: note, updatedAt: now }, leaving: [] };
  // The same decision said again moves to the front; it is not kept twice.
  const others = memory.decisions.filter((decision) => !same(decision.text, clean));
  const decisions = [note, ...others];
  return { ok: true, memory: { ...memory, decisions: decisions.slice(0, DECISIONS_MAX), updatedAt: now }, leaving: decisions.slice(DECISIONS_MAX) };
}

const stale = (note: Note, turn: number, now: number) => turn - note.turn >= DECAY_TURNS || now - note.at >= DECAY_MS;

/** After a turn settles. Notes that have gone unrefreshed for ten turns or two days leave the set and are returned, so the
 * caller can archive them. The state of the work stays while `working` (a goal is open). */
export function afterTurn(memory: ShortTerm, now: number, working: boolean): { memory: ShortTerm; leaving: Note[] } {
  const turn = memory.turn + 1;
  const leaving = memory.decisions.filter((decision) => stale(decision, turn, now));
  const next: ShortTerm = { ...memory, turn, decisions: memory.decisions.filter((decision) => !stale(decision, turn, now)), updatedAt: now };
  if (next.state && !working && stale(next.state, turn, now)) {
    leaving.push(next.state);
    delete next.state;
  }
  return { memory: next, leaving };
}

const AFTER_OUTSIDE = (note: Note) => (note.outside ? " (noted after reading outside content)" : "");

export interface NowFacts {
  /** Questions open for the person in this conversation. */
  openQuestions: number;
}

/** The short-term set as every turn carries it. Empty when there is nothing to carry. */
export function shortTermPart(memory: ShortTerm | undefined, facts: NowFacts = { openQuestions: 0 }): string {
  const lines: string[] = [];
  if (memory?.state) lines.push(`State of the work: ${memory.state.text}${AFTER_OUTSIDE(memory.state)}`);
  if (memory?.decisions.length) {
    lines.push("Decisions made here (newest first):");
    let used = lines.join("\n").length;
    for (const decision of memory.decisions) {
      const line = `- ${decision.text}${AFTER_OUTSIDE(decision)}`;
      if (used + line.length + 1 > PART_MAX_CHARS - 80) break;
      lines.push(line);
      used += line.length + 1;
    }
  }
  if (facts.openQuestions > 0) lines.push(`Waiting on the person: ${facts.openQuestions} open question${facts.openQuestions === 1 ? "" : "s"}.`);
  return lines.join("\n");
}
