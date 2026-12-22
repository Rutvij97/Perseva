// Copyright (c) 2026 the Perseva authors.
import type { ClientPerson } from "@/lib/clients";

/** One client a conversation is shared with, and when they last read it. */
export interface SeenBy {
  who: string;
  /** Absent while they have never opened it. */
  seenAt?: number;
}

/**
 * The clients one conversation is shared with, the most recent reader first and those who never opened it last. A
 * person with two shares of the same conversation is named once, by their latest reading.
 */
export function seenBy(people: readonly ClientPerson[], threadId: string): SeenBy[] {
  const out: SeenBy[] = [];
  for (const person of people) {
    const shares = person.shares.filter((share) => share.conversationId === threadId);
    if (!shares.length) continue;
    const seenAt = Math.max(0, ...shares.map((share) => share.seenAt ?? 0));
    out.push({ who: person.name?.trim() || person.email, ...(seenAt ? { seenAt } : {}) });
  }
  return out.sort((a, b) => (b.seenAt ?? 0) - (a.seenAt ?? 0) || a.who.localeCompare(b.who));
}
