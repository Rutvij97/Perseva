import { describe, expect, it } from "vitest";
import { keepOlderLoaded } from "./keep-older-loaded";
import type { Message } from "./store";

const message = (id: string, parentId?: string) => ({ id, parentId, role: "user", kind: "text", text: id, at: 1 }) as unknown as Message;
const chain = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => message(`m${from + i}`, from + i > 1 ? `m${from + i - 1}` : undefined));
const ids = (owner: { messages: Message[] }) => owner.messages.map((entry) => entry.id);

describe("a reload that brings only the end of a conversation", () => {
  it("keeps the older messages already scrolled back to, when the new page overlaps them", () => {
    const previous = { threadId: "t", messages: chain(1, 8), hasMore: false };
    const next = { threadId: "t", messages: chain(6, 10), hasMore: true };
    const kept = keepOlderLoaded(previous, next);
    expect(ids(kept)).toEqual(chain(1, 10).map((entry) => entry.id));
    expect(kept.hasMore).toBe(false);
  });

  it("does not trust a page that only follows on from the last message held: rows of another branch may lie between", () => {
    const next = { threadId: "t", messages: chain(6, 9), hasMore: true };
    expect(keepOlderLoaded({ threadId: "t", messages: chain(3, 5), hasMore: true }, next)).toBe(next);
  });

  it("takes the new page alone when it does not join on: another conversation, another branch, a gap, or nothing older on the server", () => {
    const next = { threadId: "t", messages: chain(20, 24), hasMore: true };
    expect(keepOlderLoaded(undefined, next)).toBe(next);
    expect(keepOlderLoaded({ threadId: "other", messages: chain(1, 19), hasMore: false }, next)).toBe(next);
    expect(keepOlderLoaded({ threadId: "t", messages: chain(1, 10), hasMore: false }, next)).toBe(next);
    const branch = { threadId: "t", messages: [message("x1"), message("x2", "x1")], hasMore: false };
    expect(keepOlderLoaded(branch, next)).toBe(next);
    const whole = { threadId: "t", messages: chain(1, 4), hasMore: false };
    expect(keepOlderLoaded({ threadId: "t", messages: chain(1, 9), hasMore: false }, whole)).toBe(whole);
  });
});
