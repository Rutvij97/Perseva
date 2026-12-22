import type { Message, Store } from "../store.ts";
import { toolResultPrefix } from "../tool-results.ts";

const MESSAGE_PAGE_MAX = 200;
/** How much of a tool step's output a conversation page carries: the rest is fetched when the step is opened, so
 * switching to a conversation full of tool steps stays light. */
export const TOOL_OUTPUT_PREVIEW = 1_000;

/** undefined = absent, null = present but unusable (the caller answers 400). */
export function pageSize(raw: string | null): number | null | undefined {
  if (raw === null) return undefined;
  const size = Number(raw);
  if (!Number.isInteger(size) || size < 0) return null;
  return Math.min(size, MESSAGE_PAGE_MAX);
}

export function slimMessage(message: Message): Message | Record<string, unknown> {
  if (message.kind !== "screen" || !message.png) return message;
  const { png: _png, ...rest } = message;
  return { ...rest, hasImage: true };
}

/** A message as a conversation page carries it: slimmed, and a plain tool step's long output cut to a preview marked
 * `clipped`. Input stays whole (labels parse it), and so do rows whose tool output is the reply itself (a teammate's
 * result, a relayed message, a handoff). */
export function pageMessage(message: Message): Message | Record<string, unknown> {
  const slim = slimMessage(message);
  const tool = message.tool;
  if (!tool || message.kind !== "activity" || message.relay || message.roomRequest || message.comm || message.threadRef) return slim;
  const output = tool.output;
  if (output === undefined || output.length <= TOOL_OUTPUT_PREVIEW) return slim;
  return { ...slim, tool: { ...tool, output: toolResultPrefix(output, TOOL_OUTPUT_PREVIEW), clipped: true } };
}

/** A conversation's messages one page at a time (newest first when `before` is absent), and the page around one message. */
export function messagePages(store: Pick<Store, "messagesFor" | "messagesTail" | "activeLeaf">) {
  function messagePage(threadId: string, limit: number | undefined, before?: string | null) {
    if (limit === undefined) {
      return { messages: store.messagesFor(threadId), activeLeafId: store.activeLeaf(threadId) };
    }
    if (!before) {
      const tail = store.messagesTail(threadId, limit);
      const leaf = tail.activeLeafId;
      if (!leaf || !limit || !tail.hasMore || tail.messages.some((message) => message.id === leaf)) {
        return { messages: tail.messages.map(pageMessage), hasMore: tail.hasMore, activeLeafId: leaf };
      }
      // The branch being read ends before this page, under newer rows of another branch. A page without its last
      // message cannot show it, so the page reaches back to a page's worth of that branch.
      const whole = store.messagesFor(threadId);
      const at = whole.findIndex((message) => message.id === leaf);
      // Further back than the largest page: the end of the conversation, as before there were short opening pages.
      if (at < 0 || whole.length - at > MESSAGE_PAGE_MAX) return { messages: tail.messages.map(pageMessage), hasMore: tail.hasMore, activeLeafId: leaf };
      const from = Math.max(0, at - limit + 1, whole.length - MESSAGE_PAGE_MAX);
      return { messages: whole.slice(from).map(pageMessage), hasMore: from > 0, activeLeafId: leaf };
    }
    const all = store.messagesFor(threadId);
    const end = all.findIndex((msg) => msg.id === before);
    const stop = end === -1 ? all.length : end;
    const start = Math.max(0, stop - limit);
    return {
      messages: all.slice(start, stop).map(pageMessage),
      hasMore: start > 0,
      activeLeafId: store.activeLeaf(threadId),
    };
  }

  function messageWindow(threadId: string, messageId: string, limit: number) {
    const all = store.messagesFor(threadId);
    const index = all.findIndex((message) => message.id === messageId);
    if (index < 0) return null;
    const before = Math.floor((limit - 1) / 2);
    const start = Math.max(0, Math.min(index - before, all.length - limit));
    const stop = Math.min(all.length, start + limit);
    return { messages: all.slice(start, stop).map(pageMessage), hasMore: start > 0 };
  }

  return { messagePage, messageWindow };
}
