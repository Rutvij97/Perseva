// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { BUSY_QUIET_MS, LOADED_QUIET_MS, MEASURE_PAGE, parseMeasure, QUIET_MS, READABLE_STEP_MS, untilReadable, type ReadableProbe } from "./readable.ts";

/** A page as a script of what is true from each moment on, read on a clock only the watch itself moves. */
interface Moment { at: number; text?: number; controls?: number; events?: string[]; pending?: number; unreadable?: boolean }

function scripted(moments: Moment[]): ReadableProbe & { looks: number; clock: () => number } {
  let now = 0;
  const upTo = () => moments.filter((moment) => moment.at <= now);
  const latest = <K extends "text" | "controls" | "pending" | "unreadable">(key: K) => upTo().filter((moment) => moment[key] !== undefined).at(-1)?.[key];
  const probe = {
    looks: 0,
    clock: () => now,
    saw: (event: string) => upTo().some((moment) => moment.events?.includes(event)),
    measure: async () => { probe.looks++; return latest("unreadable") ? null : { text: latest("text") ?? 0, controls: latest("controls") ?? 0 }; },
    pending: () => latest("pending") ?? 0,
    now: () => now,
    sleep: async (ms: number) => { now += ms; },
  };
  return probe;
}

describe("when a page is worth reading", () => {
  it("reads an ordinary page as soon as it has loaded and nothing more is on its way", async () => {
    const page = scripted([{ at: 0, pending: 1 }, { at: 200, text: 6_000, controls: 220, events: ["DOMContentLoaded"] }, { at: 300, events: ["load"], pending: 0 }]);
    const result = await untilReadable(page, { capMs: 6_000 });
    expect(result).toMatchObject({ settled: true, by: "quiet-network" });
    // A quarter of a second of stillness after the last request, measured in whole looks: not the old wait for `load` plus a second.
    expect(result.waitedMs).toBeLessThanOrEqual(300 + QUIET_MS + 2 * READABLE_STEP_MS);
  });

  it("waits for a page that draws itself after it has loaded, however still its empty shell stands", async () => {
    const page = scripted([
      { at: 0, pending: 3 }, { at: 100, text: 11, controls: 60, events: ["DOMContentLoaded", "load"] },
      { at: 1_700, text: 600, controls: 170 }, { at: 2_100, text: 2_100, controls: 227 }, { at: 2_300, pending: 0 },
    ]);
    const result = await untilReadable(page, { capMs: 6_000 });
    expect(result.settled).toBe(true);
    expect(result.waitedMs).toBeGreaterThanOrEqual(2_300);
    expect(result.waitedMs).toBeLessThan(2_300 + QUIET_MS + 2 * READABLE_STEP_MS + 1);
  });

  it("does not take a pause between two requests for the end: the network has to stay quiet", async () => {
    const page = scripted([
      { at: 0, text: 1_800, controls: 70, events: ["DOMContentLoaded", "load"], pending: 0 },
      { at: 200, pending: 2 }, { at: 700, text: 8_000, controls: 260, pending: 0 },
    ]);
    const result = await untilReadable(page, { capMs: 6_000 });
    expect(result.settled).toBe(true);
    expect(result.waitedMs).toBeGreaterThanOrEqual(700 + QUIET_MS);
  });

  it("reads a page whose document never ends once it has stood still, long before `load`", async () => {
    // A page sent as a stream, or one advert that never answers: everything a reader wants is there at once.
    const page = scripted([{ at: 0, pending: 4 }, { at: 400, text: 8_281, controls: 234 }]);
    const result = await untilReadable(page, { capMs: 6_000 });
    expect(result).toMatchObject({ settled: true, by: "still" });
    expect(result.waitedMs).toBeGreaterThanOrEqual(400 + BUSY_QUIET_MS);
    expect(result.waitedMs).toBeLessThan(400 + BUSY_QUIET_MS + 2 * READABLE_STEP_MS + 1);
  });

  it("reads a loaded page with a page's worth of text although something on it keeps the network busy", async () => {
    const page = scripted([{ at: 0, pending: 1 }, { at: 300, text: 4_000, controls: 80, events: ["DOMContentLoaded", "load"] }]);
    const result = await untilReadable(page, { capMs: 6_000 });
    expect(result).toMatchObject({ settled: true, by: "loaded" });
    expect(result.waitedMs).toBeGreaterThanOrEqual(300 + LOADED_QUIET_MS);
    expect(result.waitedMs).toBeLessThan(BUSY_QUIET_MS);
  });

  it("gives up at the time allowed on a page that never stops changing, and says it did not settle", async () => {
    const page = scripted(Array.from({ length: 200 }, (_, index) => ({ at: index * 100, text: 500 + index, controls: 5, pending: 1, ...(index === 0 ? { events: ["DOMContentLoaded", "load"] } : {}) })));
    const result = await untilReadable(page, { capMs: 2_000 });
    expect(result).toMatchObject({ settled: false, by: "cap" });
    expect(result.waitedMs).toBeLessThanOrEqual(2_000);
  });

  it("gives up at the time allowed on a page that shows nothing and keeps asking for more", async () => {
    const page = scripted([{ at: 0, text: 0, controls: 0, events: ["DOMContentLoaded", "load"], pending: 1 }]);
    expect(await untilReadable(page, { capMs: 1_500 })).toMatchObject({ settled: false, by: "cap" });
  });

  it("does not wait on a loaded page it cannot ask, such as one behind a dialog", async () => {
    const page = scripted([{ at: 0, unreadable: true, events: ["load"] }]);
    expect(await untilReadable(page, { capMs: 6_000 })).toMatchObject({ settled: false, by: "unreadable", waitedMs: 0 });
    expect(page.looks).toBe(1);
  });

  it("never waits past the time allowed, even with none left", async () => {
    const page = scripted([{ at: 0, text: 0, pending: 1 }]);
    expect(await untilReadable(page, { capMs: 0 })).toMatchObject({ settled: false, waitedMs: 0 });
  });

  it("takes Chrome's own word that the network is quiet", async () => {
    const page = scripted([{ at: 0, text: 50, controls: 2, pending: 1, events: ["DOMContentLoaded", "networkIdle"] }]);
    expect(await untilReadable(page, { capMs: 6_000 })).toMatchObject({ settled: true, by: "quiet-network" });
  });

  it("does not take Chrome's \"almost idle\" for quiet: one request in flight is a page fetching its content", async () => {
    const page = scripted([{ at: 0, text: 7, controls: 0, pending: 1, events: ["DOMContentLoaded", "load", "networkAlmostIdle"] }, { at: 900, text: 1_600, controls: 40, pending: 0 }]);
    const result = await untilReadable(page, { capMs: 6_000 });
    expect(result.settled).toBe(true);
    expect(result.waitedMs).toBeGreaterThanOrEqual(900 + QUIET_MS);
  });

  it("reads the page's measure only in the one form its script gives", () => {
    expect(parseMeasure("8281/234")).toEqual({ text: 8281, controls: 234 });
    expect(parseMeasure("0/0")).toEqual({ text: 0, controls: 0 });
    for (const not of [undefined, null, 12, "", "12", "a/b", "1/2/3", { text: 1 }]) expect(parseMeasure(not)).toBeNull();
    expect(MEASURE_PAGE).toContain("innerText");
  });
});
