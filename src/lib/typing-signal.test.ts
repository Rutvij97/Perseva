// Copyright (c) 2026 the Perseva authors.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LISTENING_MS, noteTyping, stopTyping } from "./typing-signal";

const seen: Array<string | null> = [];
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useSyncExternalStore: (subscribe: (listener: () => void) => () => void, read: () => unknown) => { subscribe(() => seen.push(read() ? "yes" : null)); return read(); },
}));

describe("who the person is writing to", () => {
  beforeEach(() => { vi.useFakeTimers(); seen.length = 0; stopTyping(); });
  afterEach(() => { vi.useRealTimers(); });

  it("is that assistant while they type and for a moment after, then nobody", async () => {
    const { useBeingWrittenTo } = await import("./typing-signal");
    expect(useBeingWrittenTo("scout")).toBe(false);
    noteTyping("scout");
    expect(useBeingWrittenTo("scout")).toBe(true);
    expect(useBeingWrittenTo("other")).toBe(false);
    vi.advanceTimersByTime(LISTENING_MS - 1);
    noteTyping("scout");
    vi.advanceTimersByTime(LISTENING_MS - 1);
    expect(useBeingWrittenTo("scout")).toBe(true);
    vi.advanceTimersByTime(2);
    expect(useBeingWrittenTo("scout")).toBe(false);
  });

  it("moves with them to another assistant, and ignores a box that belongs to none", async () => {
    const { useBeingWrittenTo } = await import("./typing-signal");
    noteTyping("scout");
    noteTyping("quill");
    expect(useBeingWrittenTo("scout")).toBe(false);
    expect(useBeingWrittenTo("quill")).toBe(true);
    noteTyping(null);
    expect(useBeingWrittenTo("quill")).toBe(true);
    expect(useBeingWrittenTo(null)).toBe(false);
  });
});
