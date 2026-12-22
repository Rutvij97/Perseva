// Copyright (c) 2026 the Perseva authors.
import { dateWords } from "../text/dates.ts";
import { pairs, runs, unspaced } from "../text/words.ts";
import type { MemoryItem } from "../context/prompt.ts";

/** One readable memory file: a topic, a person, a project. Files are the record; nothing here is hidden state. */
export interface MemorySource {
  id: string;
  title: string;
  text: string;
  /** Other names its subject goes by. Every passage of the file is found by them, as by its title. */
  also?: readonly string[];
  updatedAt?: number;
}

export interface Passage extends MemoryItem {
  source: string;
  title: string;
  also?: readonly string[];
  updatedAt?: number;
}

export interface RecallQuery {
  /** The message that starts the turn. */
  message: string;
  /** The open goal's objective and the item being done, when there is one. */
  goal?: string;
  /** Decisions and the state of the work from short-term memory. */
  notes?: readonly string[];
}

export interface Ranked extends Passage {
  score: number;
}

export const PASSAGE_MAX_CHARS = 600;
const RECENT_MS = 30 * 24 * 60 * 60_000;
/** A passage must share this much weighted vocabulary with the query to be recalled at all: one word of the message that
 * no more than half of memory mentions is enough; a word everything mentions is not. */
export const MIN_SCORE = 1;
export const STRONG_SCORE = 3;
/** A memory smaller than this is weighed as if it held this many passages: while there are only a few notes, a word
 * they all share is not yet a common word, and still finds them. */
export const FEW_PASSAGES = 8;

const STOP = new Set(("the and for are but not you your with this that have has had was were will would can could should from into about what when where which who whom why how "
  + "all any some one two its our their them they she him her his out off over under again then than there here also just only very more most much many such each other "
  + "please thanks thank want need make made does did done get got let put see say said tell told use used like know think new now today").split(" "));

/** A short stable mark of a text, so an item's id changes when its text does. */
export function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

const LONG_ENOUGH = /^.{3,}$/su;

/** Words that carry meaning: letters and digits in any script, three characters or more, without the commonest English
 * words. Where a script puts no space between words, its pairs of neighbouring characters stand for them. A calendar
 * date is also one word of its own, the same however it was written, so a note dated 2030-07-03 is found by a question
 * about 3 July 2030. */
export function terms(text: string): string[] {
  return [...dateWords(text), ...runs(text).flatMap((run) => (unspaced(run) ? pairs(run) : LONG_ENOUGH.test(run) && !STOP.has(run) ? [run] : []))];
}

/** Splits a file into passages at headings, blank lines and list items, each short enough to send whole. A passage keeps the
 * heading it sits under, so a line recalled alone still says what it is about. */
export function passages(sources: readonly MemorySource[]): Passage[] {
  const out: Passage[] = [];
  for (const source of sources) {
    let heading = "";
    const blocks: string[] = [];
    let block: string[] = [];
    const flush = () => {
      const text = block.join(" ").replace(/\s+/g, " ").trim();
      if (text) blocks.push(heading && !text.startsWith(heading) ? `${heading}: ${text}` : text);
      block = [];
    };
    for (const line of source.text.split("\n")) {
      const head = /^#{1,6}\s+(.*)$/.exec(line);
      if (head) { flush(); heading = head[1]!.trim(); continue; }
      if (!line.trim()) { flush(); continue; }
      if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) flush();
      block.push(line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""));
    }
    flush();
    for (const text of blocks) {
      for (let at = 0; at < text.length; at += PASSAGE_MAX_CHARS) {
        const piece = text.slice(at, at + PASSAGE_MAX_CHARS).trim();
        if (terms(piece).length === 0) continue;
        out.push({ id: `${source.id}:${fnv(piece)}`, text: piece, source: source.id, title: source.title, ...(source.also?.length ? { also: source.also } : {}), ...(source.updatedAt !== undefined ? { updatedAt: source.updatedAt } : {}) });
      }
    }
  }
  return out;
}

const BAGS = new WeakMap<Passage, Set<string>>();
/** A passage's words, worked out once for as long as the passage is kept. */
function bagOf(passage: Passage): Set<string> {
  let bag = BAGS.get(passage);
  if (!bag) {
    bag = new Set([...terms(passage.text), ...terms(passage.title), ...(passage.also ?? []).flatMap(terms)]);
    BAGS.set(passage, bag);
  }
  return bag;
}

/** Ranks passages for a turn, best first. A terse message ("yes", "do it", "the second one") carries no vocabulary of its own,
 * so the goal and the notes then count in full instead of in part. */
export function rank(all: readonly Passage[], query: RecallQuery, now: number): Ranked[] {
  const message = new Set(terms(query.message));
  const terse = message.size < 3;
  const weights = new Map<string, number>();
  const add = (words: Iterable<string>, weight: number) => {
    for (const word of words) weights.set(word, Math.max(weights.get(word) ?? 0, weight));
  };
  add(message, 1);
  add(terms(query.goal ?? ""), terse ? 1 : 0.5);
  add((query.notes ?? []).flatMap(terms), terse ? 0.7 : 0.3);
  if (weights.size === 0 || all.length === 0) return [];

  const containing = new Map<string, number>();
  const bags = all.map(bagOf);
  for (const bag of bags) for (const word of bag) if (weights.has(word)) containing.set(word, (containing.get(word) ?? 0) + 1);
  const size = Math.max(all.length, FEW_PASSAGES);
  const rarity = (word: string) => Math.log(1 + size / (containing.get(word) ?? size));

  const ranked: Ranked[] = [];
  all.forEach((passage, index) => {
    let score = 0;
    for (const word of bags[index]!) {
      const weight = weights.get(word);
      if (weight) score += weight * rarity(word);
    }
    if (score <= 0) return;
    if (passage.updatedAt !== undefined && now - passage.updatedAt < RECENT_MS) score *= 1.2;
    if (score >= MIN_SCORE) ranked.push({ ...passage, score });
  });
  return ranked.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** How strongly memory spoke to this turn, for the slab's memory amount: 0 nothing, 1 something, 2 a lot. */
export function signals(ranked: readonly Ranked[]): 0 | 1 | 2 {
  if (ranked.length === 0) return 0;
  return ranked.filter((passage) => passage.score >= STRONG_SCORE).length >= 2 ? 2 : 1;
}

/** The recalled passages as the turn carries them, each with the file it came from. */
export function recallPart(items: readonly Passage[]): string {
  return items.map((item) => `- [${item.title}] ${item.text}`).join("\n");
}
