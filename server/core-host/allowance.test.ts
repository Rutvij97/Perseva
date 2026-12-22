// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it, vi } from "vitest";

import type { PlanProviderRow, PlanUsageReport, PlanWindow } from "../plan-usage.ts";
import { ALLOWANCE_REFRESH_MS, ALLOWANCE_STALE_MS, allowanceUsedOf, createAllowanceReader } from "./allowance.ts";

const open = (usedPercent: number | null): PlanWindow => ({ available: true, remainingPercent: usedPercent === null ? null : 100 - usedPercent, usedPercent, resetsAt: null });
const shut: PlanWindow = { available: false, remainingPercent: null, usedPercent: null, resetsAt: null };
const row = (id: string, fiveHour: PlanWindow, weekly: PlanWindow, ok = true): PlanProviderRow => ({ id, name: id, driver: "codex", plan: null, ok, error: ok ? null : "signed out", fiveHour, weekly, extra: [], models: [] });

function world(rows: () => PlanProviderRow[]) {
  let time = 1_000_000;
  const load = vi.fn(async (): Promise<PlanUsageReport> => ({ fetchedAt: new Date(time).toISOString(), providers: rows() }));
  const lines: string[] = [];
  const reader = createAllowanceReader({ instanceOf: (botId) => ({ ada: "codexMain", bo: "claudeMain" })[botId], load, now: () => time, log: (line) => lines.push(line) });
  return { reader, load, lines, tick: (ms: number) => { time += ms; } };
}

describe("how much of a provider's allowance is used", () => {
  it("is the fullest of the windows the provider reports, and nothing when it reports none", () => {
    expect(allowanceUsedOf(row("a", open(40), open(72)))).toBe(0.72);
    expect(allowanceUsedOf(row("a", open(95), shut))).toBe(0.95);
    expect(allowanceUsedOf(row("a", open(130), open(-5)))).toBe(1);
    expect(allowanceUsedOf(row("a", shut, shut))).toBeNull();
    expect(allowanceUsedOf(row("a", open(null), shut))).toBeNull();
    expect(allowanceUsedOf(row("a", open(99), open(99), false))).toBeNull();
  });

  it("is unknown until the provider has answered, then known for the bot's own engine only", async () => {
    const w = world(() => [row("codexMain", open(10), open(91))]);
    expect(w.reader.used("ada")).toBeUndefined();
    expect(w.load).toHaveBeenCalledTimes(1);
    await w.reader.refresh();
    expect(w.reader.used("ada")).toBe(0.91);
    expect(w.reader.used("bo")).toBeUndefined();
    expect(w.reader.used("nobody")).toBeUndefined();
    expect(w.load).toHaveBeenCalledTimes(1);
  });

  it("asks again every five minutes, in the background, and one question at a time", async () => {
    let used = 20;
    const w = world(() => [row("codexMain", open(used), shut)]);
    await w.reader.refresh();
    w.tick(ALLOWANCE_REFRESH_MS - 1);
    expect(w.reader.used("ada")).toBe(0.2);
    expect(w.load).toHaveBeenCalledTimes(1);
    used = 80;
    w.tick(1);
    expect(w.reader.used("ada")).toBe(0.2);
    expect(w.reader.used("ada")).toBe(0.2);
    expect(w.load).toHaveBeenCalledTimes(2);
    await w.reader.refresh();
    expect(w.reader.used("ada")).toBe(0.8);
    expect(w.load).toHaveBeenCalledTimes(2);
  });

  it("forgets a reading the provider no longer gives, and one too old to mean anything", async () => {
    let rows = [row("codexMain", open(88), shut)];
    const w = world(() => rows);
    await w.reader.refresh();
    expect(w.reader.used("ada")).toBe(0.88);
    rows = [row("codexMain", shut, shut)];
    w.tick(ALLOWANCE_REFRESH_MS);
    w.reader.used("ada");
    await w.reader.refresh();
    expect(w.reader.used("ada")).toBeUndefined();

    const failing = world(() => { throw new Error("offline"); });
    failing.load.mockImplementationOnce(async () => ({ fetchedAt: "", providers: [row("codexMain", open(50), shut)] }));
    await failing.reader.refresh();
    expect(failing.reader.used("ada")).toBe(0.5);
    failing.tick(ALLOWANCE_STALE_MS);
    expect(failing.reader.used("ada")).toBeUndefined();
    await failing.reader.refresh();
    expect(failing.lines.join("\n")).toContain("offline");
    expect(failing.reader.used("ada")).toBeUndefined();
  });
});
