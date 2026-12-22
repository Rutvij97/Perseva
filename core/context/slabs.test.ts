// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { BASE_MEMORY_CHARS, memoryBudget, slab, slabFor, SLABS } from "./slabs.ts";

describe("the slab table", () => {
  it("has 24 slabs from 5k to 400k, each larger than the last by 12 to 26 percent", () => {
    expect(SLABS).toHaveLength(24);
    expect(SLABS[0]!.ceilingTokens).toBe(5_000);
    expect(SLABS.at(-1)!.ceilingTokens).toBe(400_000);
    for (let i = 1; i < SLABS.length; i++) {
      const ratio = SLABS[i]!.ceilingTokens / SLABS[i - 1]!.ceilingTokens;
      expect(ratio).toBeGreaterThan(1.12);
      expect(ratio).toBeLessThan(1.26);
    }
  });

  it("gives memory 2,000 characters at slab 1 rising to 62,000 at slab 24, never falling", () => {
    expect(slab(1).memoryChars).toBe(2_000);
    expect(slab(24).memoryChars).toBe(62_000);
    for (let n = 2; n <= 24; n++) expect(slab(n).memoryChars).toBeGreaterThanOrEqual(slab(n - 1).memoryChars);
  });

  it("clamps slab numbers outside the table", () => {
    expect(slab(0)).toBe(slab(1));
    expect(slab(99)).toBe(slab(24));
  });
});

describe("slabFor", () => {
  it("finds the lowest slab that holds the context", () => {
    expect(slabFor(0)).toBe(1);
    expect(slabFor(5_000)).toBe(1);
    expect(slabFor(5_001)).toBe(2);
    expect(slabFor(100_000)).toBe(17);
    expect(slabFor(400_000)).toBe(24);
    expect(slabFor(900_000)).toBe(24);
  });

  it("applies headroom", () => {
    expect(slabFor(5_000, 0.15)).toBe(2);
    expect(slabFor(80_000, 0.15)).toBe(17);
  });
});

describe("memoryBudget", () => {
  it("is the base with no signal, half the column with one, all of it with two", () => {
    expect(memoryBudget(16, 0)).toBe(BASE_MEMORY_CHARS);
    expect(memoryBudget(16, 1)).toBe(slab(16).memoryChars / 2);
    expect(memoryBudget(16, 2)).toBe(slab(16).memoryChars);
    expect(memoryBudget(16, 5)).toBe(slab(16).memoryChars);
  });

  it("never exceeds the slab's column, and one signal never gives less than none", () => {
    expect(memoryBudget(1, 0)).toBe(2_000);
    expect(memoryBudget(1, 1)).toBe(2_000);
    expect(memoryBudget(1, 2)).toBe(2_000);
    expect(memoryBudget(3, 0, 8_000)).toBe(slab(3).memoryChars);
    for (let n = 1; n <= 24; n++) expect(memoryBudget(n, 1)).toBeGreaterThanOrEqual(memoryBudget(n, 0));
  });
});

