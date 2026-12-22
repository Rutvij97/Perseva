import { describe, expect, it } from "vitest";
import { COMPACT_CEILING_TOKENS, compactBudget, compactionReading, compactionReadings, contextWindowFor, meterBudget, meterReading, shouldCompact, DEFAULT_CONTEXT_WINDOW } from "./context-budget.ts";

it("keeps compaction reachable below small model windows", () => {
  expect(compactBudget(8_000)).toBe(6_400);
  expect(compactBudget(2_000, 20_000)).toBe(1_800);
  expect(compactBudget(100_000, 0.7, 50_000)).toBe(45_000);
});

it("rejects invalid window values and ignores invalid provider readings", () => {
  for (const value of [NaN, Infinity, 0, -1]) {
    expect(() => compactBudget(value)).toThrow();
    expect(contextWindowFor(undefined, undefined, value)).toBe(DEFAULT_CONTEXT_WINDOW);
  }
});

it("prefers measured context, and otherwise estimates without using summed tool-round input", () => {
  expect(shouldCompact({ contextTokens: 1_000, estimatedBytes: 80_000, budget: 8_000, window: 10_000 })).toBe(false);
  expect(shouldCompact({ estimatedBytes: 40_000, budget: 8_000, window: 10_000 })).toBe(true);
});

it("does not let the regrowth floor defer compaction past window headroom", () => {
  expect(shouldCompact({ contextTokens: 9_000, estimatedBytes: 0, budget: 8_000, floor: 8_500, window: 10_000 })).toBe(true);
  expect(shouldCompact({ contextTokens: 8_600, estimatedBytes: 0, budget: 8_000, floor: 8_500, window: 10_000 })).toBe(false);
});

it("does not let the regrowth floor outrun a known native compaction threshold", () => {
  const window = 1_000_000;
  const nativeCompactAt = 200_000;
  const budget = compactBudget(window, undefined, nativeCompactAt);
  expect(budget).toBe(180_000);
  expect(shouldCompact({ contextTokens: 180_000, estimatedBytes: 0, budget, floor: 175_000, window, nativeCompactAt })).toBe(true);
  expect(shouldCompact({ contextTokens: 179_999, estimatedBytes: 0, budget, floor: 175_000, window, nativeCompactAt })).toBe(false);
});

it("times compaction from a driver's reading unless the driver reports it for the meter only", () => {
  const reading = { tokens: 190_000, window: 200_000 };
  // Claude and Codex: the reading is what compaction acts on.
  expect(compactionReading({}, reading)).toBe(reading);
  expect(compactionReading(undefined, reading)).toBe(reading);
  // ACP agents: shown on the meter only.
  expect(compactionReading({ contextReading: "meter" }, reading)).toBeUndefined();
  expect(compactionReading({ contextReading: "meter" }, undefined)).toBeUndefined();
  const window = contextWindowFor("unknown-model", undefined, compactionReading({ contextReading: "meter" }, reading)?.window);
  expect(window).toBe(DEFAULT_CONTEXT_WINDOW);
  expect(shouldCompact({ contextTokens: compactionReading({ contextReading: "meter" }, reading)?.tokens, estimatedBytes: 4_000,
    budget: compactBudget(window), window })).toBe(false);
});

it("folds a conversation at the ceiling however large the window, unless a size is set", () => {
  expect(compactBudget(200_000)).toBe(160_000);
  expect(compactBudget(1_048_576)).toBe(COMPACT_CEILING_TOKENS);
  // A share or a count says otherwise.
  expect(compactBudget(1_048_576, 0.8)).toBe(838_860);
  expect(compactBudget(1_048_576, 500_000)).toBe(500_000);
  expect(shouldCompact({ contextTokens: 387_570, estimatedBytes: 0, budget: compactBudget(1_048_576), window: 1_048_576 })).toBe(true);
});

it("holds a meter-only engine to the ceiling alone: its own count folds a conversation far below a large window's limit", () => {
  const acp = { contextReading: "meter" as const };
  // An agent on a million-token window sheds nothing at 387,570 tokens, and every turn reads them all.
  const large = { tokens: 387_570, window: 1_048_576 };
  expect(meterReading(acp, large)).toBe(387_570);
  expect(shouldCompact({ estimatedBytes: 4_000, budget: compactBudget(DEFAULT_CONTEXT_WINDOW), window: DEFAULT_CONTEXT_WINDOW,
    meterTokens: meterReading(acp, large), meterBudget: meterBudget() })).toBe(true);
  // Near a 200k window's own limit the agent is left to shed context itself.
  expect(shouldCompact({ estimatedBytes: 4_000, budget: compactBudget(DEFAULT_CONTEXT_WINDOW), window: DEFAULT_CONTEXT_WINDOW,
    meterTokens: meterReading(acp, { tokens: 190_000, window: 200_000 }), meterBudget: meterBudget() })).toBe(false);
  // A set token count moves the ceiling; a share needs the window the agent itself reported.
  expect(meterBudget(500_000)).toBe(500_000);
  expect(meterBudget(0.7)).toBe(COMPACT_CEILING_TOKENS);
  expect(meterBudget(0.5, 128_000)).toBe(64_000);
  // Rebuilt and still 240k: folding again would not shrink it, so it waits to grow by a quarter.
  const rebuilt = { estimatedBytes: 4_000, budget: 200_000, window: 1_048_576, meterBudget: meterBudget(), floor: 240_000 };
  expect(shouldCompact({ ...rebuilt, meterTokens: 250_000 })).toBe(false);
  expect(shouldCompact({ ...rebuilt, meterTokens: 300_000 })).toBe(true);
  // Claude and Codex are timed from their reading against the window: the meter path is not theirs.
  expect(meterReading({}, large)).toBeUndefined();
  expect(meterReading(acp, undefined)).toBeUndefined();
});


it("says whose count a decision rests on: the engine's own, or only an estimate of the conversation", () => {
  const acp = { contextReading: "meter" as const };
  expect(compactionReadings({}, { tokens: 190_000, window: 1_000_000 }).counted).toBe(190_000);
  expect(compactionReadings(acp, { tokens: 387_570, window: 1_048_576 }).counted).toBe(387_570);
  // A meter below its ceiling decides nothing: if the conversation is folded then, it is on the estimate.
  expect(compactionReadings(acp, { tokens: 10, window: 1_048_576 }, 100).counted).toBeUndefined();
  expect(compactionReadings(acp, undefined).counted).toBeUndefined();
  expect(compactionReadings({}, undefined).counted).toBeUndefined();
});

describe("the size a rebuilt session starts at", () => {
  it("is the first reading after the rebuild, taken once", async () => {
    const { floorFromFirstReading, shouldCompact } = await import("./context-budget.ts");
    expect(floorFromFirstReading({ appliedCompactionId: "c1" }, 130_000)).toBe(130_000);
    expect(floorFromFirstReading({ appliedCompactionId: "c1", contextFloor: 130_000 }, 290_000), "a later reading never raises it").toBeUndefined();
    expect(floorFromFirstReading({}, 130_000), "nothing was rebuilt").toBeUndefined();
    expect(floorFromFirstReading(undefined, 130_000)).toBeUndefined();
    for (const none of [undefined, 0, Number.NaN]) expect(floorFromFirstReading({ appliedCompactionId: "c1" }, none)).toBeUndefined();
    // With that floor a long first turn does not move the ceiling: 290k is folded, where a floor read at the turn's end (290k) would wait for 362k.
    const at = (floor: number) => shouldCompact({ estimatedBytes: 0, budget: 200_000, floor, window: 1_048_576, meterTokens: 291_000, meterBudget: 200_000 });
    expect(at(130_000)).toBe(true);
    expect(at(290_000)).toBe(false);
  });
});
