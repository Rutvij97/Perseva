// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { fitReplay, REBUILD_MAX_BYTES, rebuildRoom, REPLAY_MAX_BYTES, REPLAY_MIN_BYTES, replayRoom } from "./replay.ts";
import { SLABS } from "./slabs.ts";

describe("the room a slab gives a replay", () => {
  it("grows with the slab, between a floor above the server's rule and a ceiling", () => {
    expect(replayRoom(1).bytes).toBe(REPLAY_MIN_BYTES);
    expect(replayRoom(SLABS.length).bytes).toBe(REPLAY_MAX_BYTES);
    for (let n = 2; n <= SLABS.length; n++) expect(replayRoom(n).bytes).toBeGreaterThanOrEqual(replayRoom(n - 1).bytes);
    expect(REPLAY_MIN_BYTES).toBeGreaterThanOrEqual(2 * 4_000);
    expect(replayRoom(1).messages).toBeGreaterThan(12);
  });
});

describe("fitting what a session missed into a turn", () => {
  const room = { bytes: 1_000, messages: 5, openingChars: 100 };

  it("carries everything whole when it fits", () => {
    expect(fitReplay([100, 200, 300], room)).toEqual({ whole: 3, opening: 0, waiting: 0 });
    expect(fitReplay([], room)).toEqual({ whole: 0, opening: 0, waiting: 0 });
  });

  it("carries the newest whole and the older by their opening words, none left out", () => {
    // 400 + 400 fit; the third 400 does not, so it and the rest go in by their openings.
    expect(fitReplay([400, 400, 400, 50, 400], room)).toEqual({ whole: 2, opening: 3, waiting: 0 });
  });

  it("stops carrying whole at the message count, and opens the rest", () => {
    expect(fitReplay([1, 1, 1, 1, 1, 1, 1], room)).toEqual({ whole: 5, opening: 2, waiting: 0 });
  });

  it("always carries one message whole, however large", () => {
    expect(fitReplay([50_000], room)).toEqual({ whole: 1, opening: 0, waiting: 0 });
    expect(fitReplay([50_000, 10], room)).toEqual({ whole: 1, opening: 1, waiting: 0 });
  });

  it("makes the oldest wait only when even opening words run out of room, and counts every one", () => {
    const many = Array.from({ length: 60 }, () => 500);
    const fit = fitReplay(many, room);
    // Two whole (1,000 bytes), ten openings of 100 (1,000 bytes), the other 48 wait.
    expect(fit).toEqual({ whole: 2, opening: 10, waiting: 48 });
    expect(fit.whole + fit.opening + fit.waiting).toBe(many.length);
    // And never more openings than four for each message carried whole.
    expect(fitReplay(Array.from({ length: 100 }, () => 1), { bytes: 1_000_000, messages: 5, openingChars: 100 })).toEqual({ whole: 5, opening: 20, waiting: 75 });
  });

  it("for any sizes, accounts for every message exactly once", () => {
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let run = 0; run < 200; run++) {
      const sizes = Array.from({ length: Math.floor(next() * 80) }, () => Math.floor(next() * 3_000));
      const fit = fitReplay(sizes, { bytes: 500 + Math.floor(next() * 20_000), messages: 1 + Math.floor(next() * 30), openingChars: 50 + Math.floor(next() * 300) });
      expect(fit.whole + fit.opening + fit.waiting).toBe(sizes.length);
      if (sizes.length) expect(fit.whole).toBeGreaterThanOrEqual(1);
      expect(Math.min(fit.whole, fit.opening, fit.waiting)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("the room a rebuilt session has for the conversation", () => {
  it("is never less than the server's rule gave, grows with the slab, and stops at a ceiling", () => {
    expect(rebuildRoom(1, 24_000).bytes).toBe(24_000);
    expect(rebuildRoom(1, 60_000).bytes).toBe(60_000);
    for (let n = 2; n <= SLABS.length; n++) expect(rebuildRoom(n, 24_000).bytes).toBeGreaterThanOrEqual(rebuildRoom(n - 1, 24_000).bytes);
    expect(rebuildRoom(SLABS.length, 24_000).bytes).toBe(REBUILD_MAX_BYTES);
    // A conversation whose context held about a hundred thousand tokens comes back with far more than its last pages.
    expect(rebuildRoom(17, 24_000).bytes).toBeGreaterThan(200_000);
    expect(rebuildRoom(1, 24_000).messages).toBeGreaterThan(40);
  });

  it("keeps the openings of what does not fit to a share of the room", () => {
    for (let n = 1; n <= SLABS.length; n++) {
      const room = rebuildRoom(n, 24_000);
      expect(room.openingBytes).toBeLessThanOrEqual(room.bytes / 4);
      expect(room.openingBytes).toBeGreaterThanOrEqual(6_000);
      expect(room.openingChars).toBe(200);
    }
  });
});
