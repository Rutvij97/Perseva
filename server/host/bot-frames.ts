import { createHash } from "node:crypto";

/**
 * A bot's frame carries the bot with every one of its chats, and one turn changes a bot some nine times in bursts
 * (usage, activity, unread, busy). Each change marks the bot; the frame is built once when the burst is over, or just
 * before a frame of any other kind goes out, so pages still hear everything in the order it happened. A frame equal to
 * the last one sent for that bot says nothing new and is not sent; `sentOther` is told of a bot frame some other code
 * sent, after which the next one always goes out.
 */
export function createBotFrames(deps: { frame(botId: string): Record<string, unknown> | null; send(payload: Record<string, unknown>): void; defer?: (run: () => void) => void }) {
  const defer = deps.defer ?? queueMicrotask;
  const changed = new Set<string>();
  const sent = new Map<string, string>();
  let scheduled = false;
  let flushing = false;

  function flush(): void {
    // Sending a frame asks for a flush first: the one under way goes on in its own order.
    if (flushing) return;
    scheduled = false;
    flushing = true;
    try { sendChanged(); } finally { flushing = false; }
  }

  function sendChanged(): void {
    for (const botId of changed) {
      changed.delete(botId);
      const payload = deps.frame(botId);
      if (!payload) { sent.delete(botId); continue; }
      const mark = createHash("sha1").update(JSON.stringify(payload)).digest("base64");
      if (sent.get(botId) === mark) continue;
      deps.send(payload);
      sent.set(botId, mark);
    }
  }

  return {
    changed(botId: string): void {
      changed.add(botId);
      if (scheduled) return;
      scheduled = true;
      defer(flush);
    },
    /** Called before any other frame goes out. */
    flush(): void {
      if (changed.size) flush();
    },
    sentOther(botId: string): void {
      sent.delete(botId);
    },
    forget(botId: string): void {
      changed.delete(botId);
      sent.delete(botId);
    },
  };
}
