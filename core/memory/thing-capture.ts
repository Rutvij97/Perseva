// Copyright (c) 2026 the Perseva authors.
import { mentioned, rememberThing, THING_KINDS, type Thing, type ThingInput, type ThingKind } from "./things.ts";

/** A person, organisation or other named thing that a reading of a finished conversation says the person spoke of. */
export interface CapturedThing extends ThingInput {
  kind: ThingKind;
  /** Which of several conversations it came from, counted from 1. */
  from?: number;
  /** The person's words that name it. */
  evidence: string;
}

export const CAPTURED_THINGS_MAX = 12;

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** What a capture's answer lists as things, with everything malformed left out. The answer is a model's: nothing in it
 * is trusted beyond its shape here, and what the person really said decides the rest (`statedByPerson`). */
export function capturedThings(answer: unknown, max = CAPTURED_THINGS_MAX): CapturedThing[] {
  const list = answer && typeof answer === "object" && !Array.isArray(answer) ? (answer as { things?: unknown }).things : undefined;
  if (!Array.isArray(list)) return [];
  const out: CapturedThing[] = [];
  for (const item of list) {
    if (out.length >= max) break;
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const name = text(raw.name, 80);
    const evidence = text(raw.evidence, 400);
    if (!name || !evidence || typeof raw.kind !== "string" || !THING_KINDS.includes(raw.kind as ThingKind)) continue;
    const aliases = Array.isArray(raw.aliases) ? raw.aliases.map((alias) => text(alias, 80)).filter(Boolean) : [];
    const relates = Array.isArray(raw.relates)
      ? raw.relates.flatMap((one) => {
        const relation = one && typeof one === "object" ? (one as Record<string, unknown>) : {};
        const how = text(relation.how, 60), to = text(relation.to, 80);
        return how && to ? [{ how, to }] : [];
      })
      : [];
    const summary = text(raw.summary, 400);
    const from = typeof raw.from === "number" && Number.isInteger(raw.from) && raw.from > 0 ? raw.from : undefined;
    out.push({ name, kind: raw.kind as ThingKind, evidence, ...(aliases.length ? { aliases } : {}), ...(summary ? { summary } : {}), ...(relates.length ? { relates } : {}), ...(from ? { from } : {}) });
  }
  return out;
}

const plain = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();
const named = (name: string, said: string) => mentioned(said, [{ name, kind: "topic", aliases: [], summary: "", relations: [] }]).length > 0;

/**
 * What of a captured thing the person's own words support: the thing itself only when they named it and the evidence
 * is theirs word for word; each other name and each relation only when they wrote that name too. A summary is the
 * reader's wording, so it is kept only when every word that names something in it was the person's: it never is the
 * way a new fact comes in. Null when the person never named the thing.
 */
export function statedByPerson(thing: CapturedThing, personSaid: string): CapturedThing | null {
  if (!named(thing.name, personSaid) || !plain(personSaid).includes(plain(thing.evidence))) return null;
  const aliases = (thing.aliases ?? []).filter((alias) => named(alias, personSaid));
  const relates = (thing.relates ?? []).filter((relation) => named(relation.to, personSaid));
  const { aliases: _aliases, relates: _relates, summary: _summary, ...rest } = thing;
  return { ...rest, ...(aliases.length ? { aliases } : {}), ...(relates.length ? { relates } : {}) };
}

export interface KeptThing {
  thing: Thing;
  created: boolean;
}

/**
 * Adds captured things to what is known, one after another, so a later one may relate to an earlier one. A thing the
 * rules refuse (a name that is another's alias, a name two things would share) is left out, never forced: capture adds
 * to memory, it does not settle who is who. What is already known of a thing is never replaced, only added to.
 */
export function keepCaptured(known: readonly Thing[], captured: readonly CapturedThing[], today: string): KeptThing[] {
  const all = [...known];
  const kept: KeptThing[] = [];
  for (const one of captured) {
    const { from: _from, evidence: _evidence, ...input } = one;
    const result = rememberThing(all, input, today);
    if (!result.ok) continue;
    const before = all.findIndex((thing) => thing.name === result.thing.name);
    const same = before >= 0 && JSON.stringify(all[before]) === JSON.stringify(result.thing);
    if (same) continue;
    if (before >= 0) all[before] = result.thing; else all.push(result.thing);
    kept.push({ thing: result.thing, created: result.created });
  }
  return kept;
}
