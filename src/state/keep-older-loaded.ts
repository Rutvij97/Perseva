import type { Message } from "./store";

/** What the app asks for when it opens or reconnects: the end of each conversation. Two hundred messages of every
 * conversation was megabytes on each open; anything older arrives a page at a time as the person scrolls up. */
export const OPENING_PAGE_SIZE = 50;

/** A reload brings only the end of a conversation. Older messages the person had already scrolled back to stay, when
 * the new page joins on to them: its first message is one they hold. A page that only follows on from what they hold
 * is not trusted to join: rows of another branch may lie between. */
export function keepOlderLoaded<T extends { threadId: string; messages: Message[]; hasMore?: boolean }>(previous: T | undefined, next: T): T {
  if (!previous || previous.threadId !== next.threadId || !next.hasMore || !next.messages.length) return next;
  const first = next.messages[0]!;
  const at = previous.messages.findIndex((message) => message.id === first.id);
  if (at <= 0) return next;
  const older = previous.messages.slice(0, at);
  return { ...next, messages: [...older, ...next.messages], hasMore: previous.hasMore };
}
