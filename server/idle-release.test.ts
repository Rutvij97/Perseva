import { describe, expect, it } from "vitest";

import { createIdleRelease, readMemory, RELEASE_SETTLE_MS, RELEASE_WINDOW_MAX_MS, RELEASES_KEPT, type MemoryReading } from "./idle-release.ts";

const MB = 1024 * 1024;

function world() {
  const state = { now: 0, reading: { server: 600 * MB, available: 2000 * MB } as MemoryReading };
  const lines: string[] = [];
  const timers: { run: () => void; at: number; cancelled: boolean }[] = [];
  const release = createIdleRelease({
    read: () => ({ ...state.reading }), now: () => state.now, log: (line) => lines.push(line),
    later: (run, ms) => { const timer = { run, at: state.now + ms, cancelled: false }; timers.push(timer); return { cancel: () => { timer.cancelled = true; } }; },
  });
  const advance = (ms: number) => {
    state.now += ms;
    for (const timer of timers.splice(0)) { if (timer.cancelled) continue; if (timer.at <= state.now) timer.run(); else timers.push(timer); }
  };
  return { state, lines, release, advance, live: () => timers.filter((timer) => !timer.cancelled).length };
}

describe("createIdleRelease", () => {
  it("reads memory before a release and again once it has settled", () => {
    const w = world();
    w.release.releasing("engine");
    w.state.reading = { server: 590 * MB, available: 2400 * MB };
    expect(w.release.summary().releases).toBe(0);
    w.advance(RELEASE_SETTLE_MS);
    const summary = w.release.summary();
    expect(summary).toMatchObject({ releases: 1, gainedBytes: 400 * MB, byKind: { engine: 1, browser: 0, transcripts: 0 } });
    expect(summary.last).toMatchObject({ what: { engine: 1 }, before: { available: 2000 * MB }, after: { available: 2400 * MB }, gained: 400 * MB });
    expect(w.lines).toEqual(["idle-release: engine x1 gained=400 MB available=2000 MB->2400 MB server=600 MB->590 MB"]);
  });

  it("measures releases that fall together as one, so none is counted twice", () => {
    const w = world();
    w.release.releasing("engine");
    w.advance(1_000);
    w.release.releasing("browser");
    w.release.releasing("transcripts", 4);
    w.state.reading = { server: 500 * MB, available: 2900 * MB };
    w.advance(RELEASE_SETTLE_MS - 1);
    expect(w.release.summary().releases).toBe(0);
    w.advance(1);
    const summary = w.release.summary();
    expect(summary.releases).toBe(1);
    expect(summary.gainedBytes).toBe(900 * MB);
    expect(summary.last!.what).toEqual({ engine: 1, browser: 1, transcripts: 4 });
    expect(summary.byKind).toEqual({ engine: 1, browser: 1, transcripts: 4 });
  });

  it("closes a window at its limit however many releases keep joining it", () => {
    const w = world();
    w.release.releasing("engine");
    for (let at = 0; at < RELEASE_WINDOW_MAX_MS + 10_000; at += 1_000) { w.advance(1_000); w.release.releasing("engine"); }
    expect(w.release.summary().releases).toBeGreaterThanOrEqual(1);
    expect(w.release.summary().recent[0]!.after).toBeDefined();
  });

  it("never reports memory it did not see come back", () => {
    const w = world();
    w.release.releasing("browser");
    w.state.reading = { server: 700 * MB, available: 1500 * MB };
    w.release.settle();
    expect(w.release.summary().last).toMatchObject({ gained: 0 });
    expect(w.release.summary().gainedBytes).toBe(0);
    expect(w.live()).toBe(0);
  });

  it("keeps a bounded history and ignores an empty release", () => {
    const w = world();
    w.release.releasing("transcripts", 0);
    expect(w.live()).toBe(0);
    for (let n = 0; n < RELEASES_KEPT + 20; n += 1) { w.release.releasing("engine"); w.release.settle(); }
    const summary = w.release.summary();
    expect(summary.releases).toBe(RELEASES_KEPT + 20);
    expect(summary.recent).toHaveLength(10);
  });

  it("drops an open measurement when stopped, and survives a reading that fails", () => {
    const w = world();
    w.release.releasing("engine");
    w.release.stop();
    w.advance(RELEASE_SETTLE_MS * 2);
    expect(w.release.summary().releases).toBe(0);
    const broken = createIdleRelease({ read: () => { throw new Error("no /proc"); }, log: () => {} });
    expect(() => { broken.releasing("engine"); broken.settle(); }).not.toThrow();
    expect(broken.summary().releases).toBe(0);
  });

  it("reads this process and the machine", () => {
    const reading = readMemory();
    expect(reading.server).toBeGreaterThan(0);
    expect(reading.available).toBeGreaterThan(0);
  });

  it("takes back a release that was started and did not happen", () => {
    const w = world();
    w.release.start("browser")(false);
    w.advance(RELEASE_SETTLE_MS);
    expect(w.release.summary()).toMatchObject({ releases: 0, byKind: { browser: 0 } });
    w.release.releasing("engine");
    w.release.start("browser")(false);
    w.advance(RELEASE_SETTLE_MS);
    expect(w.release.summary().last).toMatchObject({ what: { engine: 1 } });
    expect(w.release.summary().byKind).toMatchObject({ engine: 1, browser: 0 });
  });

  it("reads a window that reached its limit before a later release joins, so that release is measured on its own", () => {
    const w = world();
    w.release.releasing("engine");
    // The limit has passed and the window's own timer has not run yet.
    w.state.now += RELEASE_WINDOW_MAX_MS;
    w.release.start("browser")(false);
    expect(w.release.summary()).toMatchObject({ releases: 1, byKind: { engine: 1, browser: 0 } });
    expect(w.release.summary().last!.what).toEqual({ engine: 1 });
    w.advance(RELEASE_SETTLE_MS);
    expect(w.release.summary().releases).toBe(1);
  });

  it("waits for a slow release before it reads, and reads once it has ended", () => {
    const w = world();
    const ended = w.release.start("browser");
    w.advance(RELEASE_SETTLE_MS * 2);
    expect(w.release.summary().releases).toBe(0);
    ended(true);
    w.advance(RELEASE_SETTLE_MS);
    expect(w.release.summary()).toMatchObject({ releases: 1, byKind: { browser: 1 } });
  });

  it("keeps a late failure out of a later reading", () => {
    const w = world();
    const ended = w.release.start("browser");
    w.release.releasing("transcripts", 2);
    w.advance(RELEASE_WINDOW_MAX_MS + RELEASE_SETTLE_MS);
    // The browser was still closing at the limit: the reading is of the transcripts alone.
    expect(w.release.summary().releases).toBe(1);
    expect(w.release.summary().last!.what).toEqual({ transcripts: 2 });
    w.release.releasing("engine");
    ended(false);
    ended(false);
    w.advance(RELEASE_SETTLE_MS);
    expect(w.release.summary().last).toMatchObject({ what: { engine: 1 } });
    expect(w.release.summary().byKind).toMatchObject({ engine: 1, browser: 0 });
  });

});
