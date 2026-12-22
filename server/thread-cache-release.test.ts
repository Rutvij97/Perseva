import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { THREAD_IDLE_MS, ThreadCache } from "./thread-cache.ts";

const rows = () => ({ messages: [], activeLeafId: "" });

describe("a transcript nobody reads", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("is given back on a timer, with no read needed to notice it, and the release is reported", () => {
    const released: number[] = [];
    const cache = new ThreadCache(() => new Set(), (count) => released.push(count));
    cache.load("a", rows() as never);
    cache.load("b", rows() as never);
    vi.advanceTimersByTime(THREAD_IDLE_MS + 59_000);
    expect(cache.size).toBe(2);
    vi.advanceTimersByTime(2_000);
    expect(cache.size).toBe(0);
    expect(released).toEqual([2]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a busy conversation and looks again later", () => {
    const released: number[] = [];
    const busy = new Set(["a"]);
    const cache = new ThreadCache(() => busy, (count) => released.push(count));
    cache.load("a", rows() as never);
    cache.load("b", rows() as never);
    vi.advanceTimersByTime(THREAD_IDLE_MS + 61_000);
    expect(cache.size).toBe(1);
    expect(released).toEqual([1]);
    expect(vi.getTimerCount()).toBe(1);
    busy.clear();
    vi.advanceTimersByTime(THREAD_IDLE_MS + 61_000);
    expect(cache.size).toBe(0);
    expect(released).toEqual([1, 1]);
  });

  it("reports nothing when there is nothing idle", () => {
    const released: number[] = [];
    const cache = new ThreadCache(() => new Set(), (count) => released.push(count));
    cache.load("a", rows() as never);
    vi.advanceTimersByTime(THREAD_IDLE_MS - 1_000);
    cache.get("a");
    vi.advanceTimersByTime(62_000);
    expect(cache.size).toBe(1);
    expect(released).toEqual([]);
  });
});
