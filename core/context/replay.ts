// Copyright (c) 2026 the Perseva authors.
import { slab } from "./slabs.ts";

/** How much of what an engine's session missed one turn may carry. */
export interface ReplayRoom {
  /** Most text, in bytes, given to messages carried whole; the same again is the most given to opening words. */
  bytes: number;
  /** Most messages carried whole. */
  messages: number;
  /** How much of a message that does not fit is carried: its opening, in characters. */
  openingChars: number;
}

export const REPLAY_MIN_BYTES = 8_000;
export const REPLAY_MAX_BYTES = 64_000;
export const REPLAY_MESSAGES = 200;
export const REPLAY_OPENING_CHARS = 200;
/** Messages carried by their opening words, as a multiple of those carried whole. */
const OPENINGS_PER_WHOLE = 4;

/**
 * The room a conversation's slab gives a replay: about a quarter of what the slab sends, never less than twice what
 * the server's rule gave any conversation, and never more than a turn should spend on catching up.
 */
export function replayRoom(slabNumber: number): ReplayRoom {
  const quarterOfSlabBytes = slab(slabNumber).ceilingTokens;
  return { bytes: Math.min(REPLAY_MAX_BYTES, Math.max(REPLAY_MIN_BYTES, quarterOfSlabBytes)), messages: REPLAY_MESSAGES, openingChars: REPLAY_OPENING_CHARS };
}

export interface ReplayFit {
  /** How many of the newest go in whole. */
  whole: number;
  /** How many of the next older go in by their opening words. */
  opening: number;
  /** How many older still wait for the next turn. They stay unseen; none is counted as given. */
  waiting: number;
}

/**
 * Splits what a session missed, sizes given newest first, into what a turn carries whole, what it carries by its
 * opening words, and what waits. At least one message always goes in whole, however large. Nothing is left out
 * without the turn being told: a message is whole, or opened, or still waiting to be given.
 */
export function fitReplay(sizesNewestFirst: readonly number[], room: ReplayRoom): ReplayFit {
  let whole = 0;
  let used = 0;
  while (whole < sizesNewestFirst.length && whole < room.messages) {
    const size = sizesNewestFirst[whole]!;
    if (whole > 0 && used + size > room.bytes) break;
    used += size;
    whole += 1;
  }
  let opening = 0;
  let openedBytes = 0;
  while (whole + opening < sizesNewestFirst.length && opening < room.messages * OPENINGS_PER_WHOLE) {
    const cost = Math.min(sizesNewestFirst[whole + opening]!, room.openingChars);
    if (openedBytes + cost > room.bytes) break;
    openedBytes += cost;
    opening += 1;
  }
  return { whole, opening, waiting: sizesNewestFirst.length - whole - opening };
}

/** How much of a conversation a session started anew is given, when its engine has nothing of it. */
export interface RebuildRoom {
  /** Most text, in bytes, of messages carried whole. */
  bytes: number;
  /** Most messages carried whole. */
  messages: number;
  /** Older messages that do not fit are carried by their opening: this much of each, in characters. */
  openingChars: number;
  /** Most text, in bytes, given to those openings together. */
  openingBytes: number;
}

export const REBUILD_MAX_BYTES = 240_000;
export const REBUILD_MESSAGES = 400;
/** A larger rebuild carries more messages too, at the server's own rate, so one made of short messages is not cut by count. */
const REBUILD_BYTES_PER_MESSAGE = 400;
const REBUILD_OPENING_MAX_BYTES = 24_000;
/** Of a slab's ceiling, in tokens of about four bytes, the share a rebuild may fill with the conversation itself. */
const REBUILD_BYTES_PER_SLAB_TOKEN = 3;

/**
 * The room a rebuilt session has for the conversation: three quarters of what the conversation's slab sends, never
 * less than the server's rule gave any conversation, never more than a rebuild should cost. A conversation that had
 * grown large is not handed back to its bot as its last few pages.
 */
export function rebuildRoom(slabNumber: number, serverBytes: number): RebuildRoom {
  const bytes = Math.min(REBUILD_MAX_BYTES, Math.max(serverBytes, slab(slabNumber).ceilingTokens * REBUILD_BYTES_PER_SLAB_TOKEN));
  return { bytes, messages: Math.max(REBUILD_MESSAGES, Math.floor(bytes / REBUILD_BYTES_PER_MESSAGE)), openingChars: REPLAY_OPENING_CHARS, openingBytes: Math.min(REBUILD_OPENING_MAX_BYTES, Math.round(bytes / 4)) };
}
