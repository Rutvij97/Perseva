import { describe, expect, it } from "vitest";

import type { Message } from "../store.ts";
import { messagePages, pageMessage, TOOL_OUTPUT_PREVIEW } from "./message-pages.ts";

const step = (output: string | undefined, extra: Partial<Message> = {}): Message => ({
  id: "m1", role: "bot", kind: "activity", at: 1, text: "", turnId: "t1",
  tool: { name: "Read", ok: true, summary: "read notes.md", input: JSON.stringify({ path: "notes.md", text: "x".repeat(5_000) }), output },
  ...extra,
} as Message);

describe("pageMessage", () => {
  it("leaves a step whose output fits the preview exactly as stored", () => {
    for (const output of [undefined, "", "short", "y".repeat(TOOL_OUTPUT_PREVIEW)]) {
      const message = step(output);
      expect(pageMessage(message)).toBe(message);
    }
  });

  it("cuts a long output to its start, marks it clipped and keeps everything else", () => {
    const message = step("z".repeat(6_000));
    const paged = pageMessage(message) as Message;
    expect(paged.tool).toEqual({ ...message.tool, output: "z".repeat(TOOL_OUTPUT_PREVIEW), clipped: true });
    expect(paged.tool!.input).toBe(message.tool!.input);
    expect({ ...paged, tool: undefined }).toEqual({ ...message, tool: undefined });
    expect(message.tool!.output).toHaveLength(6_000);
    expect(message.tool).not.toHaveProperty("clipped");
  });

  it("never splits a surrogate pair at the cut", () => {
    const output = `${"a".repeat(TOOL_OUTPUT_PREVIEW - 1)}😀${"b".repeat(50)}`;
    const paged = pageMessage(step(output)) as Message;
    expect(paged.tool!.output).toBe("a".repeat(TOOL_OUTPUT_PREVIEW - 1));
    expect(paged.tool).toHaveProperty("clipped", true);
  });

  it("keeps whole the rows whose output is the reply itself", () => {
    const long = "r".repeat(6_000);
    const rows: Array<Partial<Message>> = [
      { relay: { kind: "told", email: "bob@example.com", name: "Bob" } },
      { roomRequest: { id: "q1", phase: "result" } },
      { comm: { groupId: "g1", withBotId: "b2", withName: "Ada", withColor: "blue" } },
      { threadRef: { botId: "b1", threadId: "th2", title: "Side job" } },
      { kind: "text" },
    ];
    for (const extra of rows) {
      const message = step(long, extra);
      expect(pageMessage(message)).toBe(message);
    }
  });

  it("still drops a screen's picture", () => {
    const screen = { id: "s1", role: "bot", kind: "screen", at: 1, text: "", png: "iVBOR" } as Message;
    expect(pageMessage(screen)).toEqual({ id: "s1", role: "bot", kind: "screen", at: 1, text: "", hasImage: true });
  });
});

describe("the page a conversation opens on", () => {
  const row = (n: number, parent?: number) => ({ id: `m${n}`, parentId: parent ? `m${parent}` : undefined, role: "user", kind: "text", at: n, text: `${n}` }) as unknown as Message;
  // m1..m6 one branch; m7..m12 another, written later, hanging off m2.
  const all = [...[1, 2, 3, 4, 5, 6].map((n) => row(n, n > 1 ? n - 1 : undefined)), row(7, 2), ...[8, 9, 10, 11, 12].map((n) => row(n, n - 1))];
  const pages = (leaf: string) => messagePages({
    messagesFor: () => all,
    activeLeaf: () => leaf,
    messagesTail: (_thread, limit) => ({ messages: limit ? all.slice(-limit) : [], hasMore: all.length > limit, activeLeafId: leaf }),
  });

  it("is the end of the conversation when the branch being read ends there", () => {
    const page = pages("m12").messagePage("t", 4);
    expect(page.messages.map((message) => (message as Message).id)).toEqual(["m9", "m10", "m11", "m12"]);
    expect(page.hasMore).toBe(true);
  });

  it("reaches back to the branch being read when that ends before the newest rows", () => {
    const page = pages("m6").messagePage("t", 4);
    const ids = page.messages.map((message) => (message as Message).id);
    expect(ids[0]).toBe("m3");
    expect(ids).toContain("m6");
    expect(ids.at(-1)).toBe("m12");
    expect(page).toMatchObject({ hasMore: true, activeLeafId: "m6" });
  });

  it("stays empty when no messages were asked for", () => {
    expect(pages("m6").messagePage("t", 0).messages).toEqual([]);
  });
});
