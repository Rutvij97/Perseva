// Copy and Download give the whole conversation, not the part of it this page happens to have loaded.
import { api } from "@/state/api";
import type { Message } from "@/state/store";

const PAGE = 200;
/** A conversation longer than this is not exported from the page: 100,000 messages back from the newest one loaded. */
const MOST_PAGES = 500;

type Page = { messages?: Message[]; hasMore?: boolean };

/** The loaded messages with every older one of the same branch fetched in front of them. Throws when a page cannot be
 * had, brings nothing new while more is promised, or the conversation is longer than can be fetched: a person is never
 * handed part of a conversation as though it were all of it. */
export async function wholeTranscript(
  owner: { threadId: string; messages: readonly Message[]; hasMore?: boolean },
  page: (path: string) => Promise<Page> = (path) => api<Page>(path),
): Promise<Message[]> {
  if (owner.hasMore !== true || owner.messages.length === 0) return [...owner.messages];
  const have = new Set(owner.messages.map((message) => message.id));
  const pages: Message[][] = [];
  let oldest = owner.messages[0]!.id;
  for (let more = true, count = 0; more; count += 1) {
    if (count >= MOST_PAGES) throw new Error("the conversation is too long to export whole");
    const older = await page(`/api/threads/${owner.threadId}/messages?limit=${PAGE}&before=${encodeURIComponent(oldest)}`);
    const fresh = (older.messages ?? []).filter((message) => !have.has(message.id));
    more = older.hasMore === true;
    // The next page is asked for before the oldest message of this one, new to us or not: a page of messages already
    // held (one placed late in a list sorts oddly) still moves back through the conversation.
    const first = older.messages?.[0]?.id;
    if (more && (first === undefined || first === oldest)) throw new Error("the rest of the conversation could not be loaded");
    for (const message of fresh) have.add(message.id);
    if (fresh.length) pages.push(fresh);
    if (first !== undefined) oldest = first;
  }
  const older = pages.reverse().flat();
  return [...sameBranch(older, owner.messages[0]!), ...owner.messages];
}

/** Of the older messages, those the first loaded one descends from. The server's pages hold every branch of an edited
 * conversation; what is on screen is one of them. A conversation that records no parents has only the one. */
function sameBranch(older: Message[], first: Message): Message[] {
  if (typeof first.parentId !== "string") return first.parentId === null && older.some((message) => typeof message.parentId === "string") ? [] : older;
  const byId = new Map(older.map((message) => [message.id, message]));
  const path: Message[] = [];
  for (let at = byId.get(first.parentId); at; at = typeof at.parentId === "string" ? byId.get(at.parentId) : undefined) path.push(at);
  return path.reverse();
}
