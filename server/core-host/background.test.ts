// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { LIMIT_PAUSE_MS, SUBSCRIPTION_BACKGROUND_STOP } from "../../core/usage/governor.ts";
import { BackgroundHeld, estimatedUsage, governedText, type BackgroundGate } from "./background.ts";
import { createCoreHost } from "./host.ts";

function gateOf(admit: BackgroundGate["admit"]) {
  const seen = { recorded: [] as unknown[], cancelled: 0 };
  const gate: BackgroundGate = { admit, record: (_token, usage) => void seen.recorded.push(usage), cancel: () => void (seen.cancelled += 1) };
  return { gate, seen };
}
const GO = { kind: "go" as const, token: { id: 1, purpose: "memory_upkeep" as const, botId: "b1", conversationId: "background" } };

describe("a background text call under the governor", () => {
  it("is made when admitted, with what it was given, and what it used is counted from the sizes of what went in and came out", async () => {
    const calls: unknown[][] = [];
    const { gate, seen } = gateOf(() => GO);
    const engine = governedText({ via: "engine" as const, generateText: async (...args: never[]) => { calls.push(args); return "four score"; } }, gate)!;
    expect(engine.via).toBe("engine");
    const options = { signal: new AbortController().signal };
    expect(await (engine.generateText as unknown as (prompt: string, options: unknown) => Promise<string>)("x".repeat(400), options)).toBe("four score");
    expect(calls).toEqual([["x".repeat(400), options]]);
    expect(seen.recorded).toEqual([{ inputTokens: 100, cachedInputTokens: 0, outputTokens: 3, estimated: true }]);
    expect(seen.cancelled).toBe(0);
  });

  it("is not made when held, and says why", async () => {
    let made = 0;
    const { gate, seen } = gateOf(() => ({ kind: "stop", reason: "allowance", detail: "The provider allowance is 82% used; background work stops at 70%." }));
    const engine = governedText({ generateText: async () => { made += 1; return "never"; } }, gate)!;
    await expect(engine.generateText!()).rejects.toThrow(BackgroundHeld);
    await expect(engine.generateText!()).rejects.toThrow("82% used");
    expect(made).toBe(0);
    expect(seen.recorded).toEqual([]);
  });

  it("says whether it is held without taking a place or making a call", () => {
    let made = 0;
    const open = gateOf(() => GO);
    const free = governedText({ generateText: async () => { made += 1; return ""; } }, open.gate)!;
    expect(free.held!()).toBeNull();
    expect(open.seen).toEqual({ recorded: [], cancelled: 1 });
    const shut = gateOf(() => ({ kind: "wait", until: 9, reason: "install-cap", detail: "The daily background budget is reached." }));
    expect(governedText({ generateText: async () => "" }, shut.gate)!.held!()).toBe("The daily background budget is reached.");
    expect(shut.seen.cancelled).toBe(0);
    expect(made).toBe(0);
  });

  it("gives its admission back when the call fails, and counts nothing", async () => {
    const { gate, seen } = gateOf(() => GO);
    const engine = governedText({ generateText: async () => { throw new Error("the engine fell over"); } }, gate)!;
    await expect(engine.generateText!()).rejects.toThrow("the engine fell over");
    expect(seen).toEqual({ recorded: [], cancelled: 1 });
  });

  it("counts what went in when the call ran out of time, and pauses background work when it met the provider's limit", async () => {
    const slow = gateOf(() => GO);
    await expect(governedText({ generateText: async (_prompt: string) => { throw new Error("the helper timed out after 60s"); } }, slow.gate)!.generateText!("read this")).rejects.toThrow("timed out");
    expect(slow.seen.cancelled).toBe(0);
    expect(slow.seen.recorded).toHaveLength(1);
    const limited = gateOf(() => GO);
    let met = 0;
    await expect(governedText({ generateText: async (_prompt: string) => { throw new Error("You have hit your usage limit"); } }, { ...limited.gate, limitMet: () => { met += 1; } })!.generateText!("read this")).rejects.toThrow("usage limit");
    expect([met, limited.seen.cancelled]).toEqual([1, 1]);
  });

  it("leaves alone what is no engine, and an engine that has no text call", () => {
    const { gate } = gateOf(() => GO);
    expect(governedText(null, gate)).toBeNull();
    const silent: { via: "none"; generateText?: () => Promise<string> } = { via: "none" };
    expect(governedText(silent, gate)).toBe(silent);
  });

  it("estimates use as a quarter of the characters, rounded up, and nothing for nothing", () => {
    expect(estimatedUsage("abcde", "ab")).toEqual({ inputTokens: 2, cachedInputTokens: 0, outputTokens: 1, estimated: true });
    expect(estimatedUsage("", "")).toEqual({ inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, estimated: true });
  });
});

describe("the host's door for a bot's background work", () => {
  function world(background: number, allowanceUsed?: number) {
    const fs = memoryFs(), clock = manualClock();
    const host = createCoreHost({
      dataDir: "/data", fs, clock, newId: () => "id", knows: () => true, canStart: () => true, startTurn: async () => {},
      caps: () => ({ install: { work: 1_000_000, background } }), schedule: () => {},
      engineOf: () => ({ name: "claude-main", model: "claude-sonnet-5" }),
      ...(allowanceUsed === undefined ? {} : { allowanceUsed: () => allowanceUsed }),
    });
    return { host, fs, clock };
  }
  const ledger = (fs: ReturnType<typeof memoryFs>) => [...fs.files.entries()].filter(([path]) => path.includes("/usage/")).flatMap(([, text]) => text.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)));

  it("admits upkeep within the day's background budget, writes what it used to the ledger, and holds it once the budget is used", async () => {
    const { host, fs } = world(150);
    const engine = governedText({ generateText: async () => "y".repeat(400) }, host.background("b1", "memory_upkeep"))!;
    await (engine.generateText as unknown as (prompt: string) => Promise<string>)("x".repeat(400));
    expect(ledger(fs)).toMatchObject([{ purpose: "memory_upkeep", botId: "b1", conversationId: "background", engine: "claude-main", model: "claude-sonnet-5", inputTokens: 100, outputTokens: 100, estimated: true }]);
    expect(host.governor.status().install.background).toBeGreaterThanOrEqual(150);
    await expect((engine.generateText as unknown as (prompt: string) => Promise<string>)("again")).rejects.toThrow("daily background budget");
    expect(ledger(fs)).toHaveLength(1);
    // Work the person is waiting for is not held by it.
    expect(host.governor.admit({ purpose: "person_turn", botId: "b1", conversationId: "t1" }).kind).toBe("go");
  });

  it("holds upkeep when most of the provider's allowance is used, and after a limit was met", async () => {
    const nearly = world(1_000_000, SUBSCRIPTION_BACKGROUND_STOP);
    expect(nearly.host.background("b1", "memory_upkeep").admit()).toMatchObject({ kind: "stop", reason: "allowance" });
    expect(world(1_000_000, SUBSCRIPTION_BACKGROUND_STOP - 0.01).host.background("b1", "skill_review").admit().kind).toBe("go");
    const limited = world(1_000_000);
    limited.host.governor.noteLimitError();
    expect(limited.host.background("b1", "memory_upkeep").admit()).toMatchObject({ kind: "wait", reason: "limit-pause" });
    limited.clock.advance(LIMIT_PAUSE_MS);
    expect(limited.host.background("b1", "memory_upkeep").admit().kind).toBe("go");
  });
});
