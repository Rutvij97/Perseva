// Copyright (c) 2026 the Perseva authors.
import { mentioned, rememberThing, type Thing } from "../memory/things.ts";

/** How a thing the bot knows points at a skill written for work with it. */
export const SKILL_RELATION = "has the skill";
export const SKILL_LINKS_MAX = 5;

/**
 * The known things a learned skill speaks of, each with the skill added to what is known of it: so that a turn about
 * "Acme" carries the name of the skill for invoicing Acme, whatever words the person uses for the task. Only things the
 * bot already keeps are linked; a skill never makes a thing. A thing that cannot take the link is left as it was.
 */
export function skillLinks(known: readonly Thing[], skill: { name: string; text: string }, today: string, max = SKILL_LINKS_MAX): Thing[] {
  const name = skill.name.trim();
  if (!name) return [];
  const out: Thing[] = [];
  for (const thing of mentioned(skill.text, known)) {
    if (out.length >= max) break;
    if (thing.relations.some((relation) => relation.how === SKILL_RELATION && relation.to.toLowerCase() === name.toLowerCase())) continue;
    const linked = rememberThing(known, { name: thing.name, relates: [{ how: SKILL_RELATION, to: name }] }, today);
    if (linked.ok) out.push(linked.thing);
  }
  return out;
}
