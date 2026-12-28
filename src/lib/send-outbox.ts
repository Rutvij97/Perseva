// A message being sent is kept on this device until the conversation shows it. Sending clears the composer at once, so
// a page reloaded or closed before the server took the message would otherwise lose it: neither sent nor still a draft.
// It is kept whole (its send id, what it replied to, its mode): sent again it is the same send, which the server takes once.
import type { Attachment } from "@/lib/composer-attachments";
import type { FailedComposerSend } from "@/lib/drafts";

const KEY = "psv-sends-in-flight";
const MOST = 20;
const TOO_OLD_MS = 24 * 60 * 60_000;

export interface SendInFlight extends Partial<Pick<FailedComposerSend, "requestText" | "replyToId" | "threadId" | "channelMode" | "mentions" | "followUp">> {
  draftId: string; sendId: string; text: string; attachments: Attachment[]; at: number;
}
type Store = Pick<Storage, "getItem" | "setItem"> | undefined;

/** Sends this page itself started: while the page lives, its own failure handling puts a failed one back. */
const startedHere = new Set<string>();

function read(store: Store): SendInFlight[] {
  try {
    const parsed = JSON.parse(store?.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((one): one is SendInFlight => Boolean(one) && typeof one.draftId === "string"
      && typeof one.sendId === "string" && typeof one.text === "string" && Array.isArray(one.attachments) && typeof one.at === "number") : [];
  } catch { return []; }
}
function write(store: Store, sends: SendInFlight[]): void {
  try { store?.setItem(KEY, JSON.stringify(sends.slice(-MOST))); } catch { /* no storage: a reload then loses what it always lost */ }
}
const storage = (): Store => { try { return window.localStorage; } catch { return undefined; } };

export function noteSendInFlight(send: SendInFlight, store: Store = storage()): void {
  startedHere.add(send.sendId);
  write(store, [...read(store).filter((one) => one.sendId !== send.sendId), send]);
}

export function settleSendInFlight(sendId: string, store: Store = storage()): void {
  startedHere.delete(sendId);
  const sends = read(store);
  if (sends.some((one) => one.sendId === sendId)) write(store, sends.filter((one) => one.sendId !== sendId));
}

/** A message as shown before the server took it is not the server's copy (src/state/optimistic-send.ts). */
const serverCopy = (message: { id?: string; sendId?: string }): boolean => Boolean(message.sendId) && message.id !== `optimistic-${message.sendId}`;

/** Forgets every send the conversation now shows as the server's own copy: it arrived, so nothing of it is kept on this
 * device. The copy shown the moment Send is pressed does not count: that one has not reached the server yet. */
export function settleArrivedSends(messages: ReadonlyArray<{ id?: string; sendId?: string }>, store: Store = storage()): void {
  if (startedHere.size === 0 && !store?.getItem(KEY)) return;
  const arrived = new Set<string>();
  for (const message of messages) if (serverCopy(message)) arrived.add(message.sendId!);
  if (arrived.size === 0) return;
  for (const sendId of arrived) startedHere.delete(sendId);
  const sends = read(store);
  if (sends.some((one) => arrived.has(one.sendId))) write(store, sends.filter((one) => !arrived.has(one.sendId)));
}

/** The sends a reload cut off in this conversation, oldest first. One the conversation already shows went through and
 * is forgotten, as is one older than a day. One from before the oldest message loaded here cannot be told yet: it is
 * neither handed back nor forgotten, and waits for the older messages or the day's end. One this page started, or was already handed, is still its own to settle. Each handed back stays on record until it
 * arrives or `settleSendInFlight` is called for it (sent again and failed, or thrown away), so a second reload loses
 * nothing; `take` says which the caller can put back now, and the others wait for the next time. */
export function interruptedSends(
  draftId: string,
  loaded: { messages: ReadonlyArray<{ id?: string; sendId?: string; at?: number }>; hasMore?: boolean },
  take: (send: SendInFlight, newest: boolean) => boolean = () => true,
  now = Date.now(),
  store: Store = storage(),
): SendInFlight[] {
  const sends = read(store), mine = sends.filter((one) => one.draftId === draftId && !startedHere.has(one.sendId));
  if (mine.length === 0) return [];
  const arrived = new Set(loaded.messages.filter(serverCopy).map((message) => message.sendId));
  const oldestLoaded = loaded.hasMore === true ? loaded.messages[0]?.at : undefined;
  const gone = mine.filter((one) => arrived.has(one.sendId) || now - one.at > TOO_OLD_MS);
  if (gone.length) write(store, sends.filter((one) => !gone.includes(one)));
  const open = mine.filter((one) => !gone.includes(one) && !(oldestLoaded !== undefined && oldestLoaded > one.at));
  const handed = open.filter((one, at) => take(one, at === open.length - 1));
  for (const one of handed) startedHere.add(one.sendId);
  return handed;
}

/** For tests: a new page has started none of the sends on record. */
export function forgetSendsStartedHere(): void { startedHere.clear(); }
