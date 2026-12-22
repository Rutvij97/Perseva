// What the server gave back from bots that were doing nothing, measured. An idle bot's engine, its browser and its parsed
// transcript are each given back by the code that owns them; each can be rebuilt from disk the next time the bot is
// used. This keeps the record: memory read just before a release and again once the freed processes have gone, so
// "idle bots cost nothing" is a number that can be checked rather than a belief. The number is what was seen, not
// proof of cause: other work on the machine in the same seconds adds to it or takes from it.
import { availableMemory } from "./box-memory.ts";

export type Released = "engine" | "browser" | "transcripts";

export interface MemoryReading {
  /** This server's own resident memory. */
  server: number;
  /** What the machine, or the server's cgroup, still has free. */
  available: number;
}

export interface ReleaseRecord {
  at: number;
  /** How many of each kind this record covers: releases that fall within one settling time are measured as one. */
  what: Partial<Record<Released, number>>;
  before: MemoryReading;
  after: MemoryReading;
  /** How much more memory was available after than before, never below zero. */
  gained: number;
}

export interface IdleReleaseSummary {
  releases: number;
  gainedBytes: number;
  byKind: Record<Released, number>;
  last: ReleaseRecord | null;
  recent: ReleaseRecord[];
}

export const RELEASE_SETTLE_MS = 3_000;
export const RELEASE_WINDOW_MAX_MS = 15_000;
export const RELEASES_KEPT = 50;

const MB = 1024 * 1024;
const mb = (bytes: number) => `${Math.round(bytes / MB)} MB`;

export interface IdleReleaseOptions {
  read?: () => MemoryReading;
  now?: () => number;
  log?: (line: string) => void;
  /** Schedules the second reading; the timer must not keep the process alive. */
  later?: (run: () => void, ms: number) => { cancel(): void };
}

export interface IdleRelease {
  /** Call just BEFORE giving something back: the first reading is taken here. */
  releasing(what: Released, count?: number): void;
  /** For a release that takes a while and can fail: call before it, and call what it returns when the outcome is
   *  known. Its reading waits for that outcome, and one that did not happen is taken out of its own reading only. */
  start(what: Released): (released: boolean) => void;
  summary(): IdleReleaseSummary;
  /** Takes the second reading now, for a caller that cannot wait. */
  settle(): void;
  stop(): void;
}

export function readMemory(): MemoryReading {
  return { server: process.memoryUsage.rss(), available: availableMemory() };
}

function unrefLater(run: () => void, ms: number) {
  const timer = setTimeout(run, ms);
  timer.unref?.();
  return { cancel: () => clearTimeout(timer) };
}

export function createIdleRelease(options: IdleReleaseOptions = {}): IdleRelease {
  const read = options.read ?? readMemory;
  const now = options.now ?? Date.now;
  const log = options.log ?? ((line: string) => console.log(line));
  const later = options.later ?? unrefLater;
  const records: ReleaseRecord[] = [];
  const byKind: Record<Released, number> = { engine: 0, browser: 0, transcripts: 0 };
  let releases = 0, gainedBytes = 0;
  type Window = { at: number; what: Partial<Record<Released, number>>; before: MemoryReading; timer: { cancel(): void }; unfinished: number; under: Partial<Record<Released, number>> };
  let open: Window | null = null;

  const close = () => {
    const window = open;
    if (!window) return;
    // A release still under way is waited for, up to the window's limit: its memory is not back yet.
    const left = RELEASE_WINDOW_MAX_MS - (now() - window.at);
    if (window.unfinished > 0 && left > 0) { window.timer.cancel(); window.timer = later(close, left); return; }
    open = null;
    window.timer.cancel();
    // What is still under way at the limit is not part of this reading: whether it happened is not known yet.
    for (const [kind, count] of Object.entries(window.under) as [Released, number][]) {
      const left = (window.what[kind] ?? 0) - count;
      if (left > 0) window.what[kind] = left; else delete window.what[kind];
    }
    if (Object.keys(window.what).length === 0) return;
    let after: MemoryReading;
    try { after = read(); } catch { return; }
    const gained = Math.max(0, after.available - window.before.available);
    const record: ReleaseRecord = { at: window.at, what: window.what, before: window.before, after, gained };
    records.push(record);
    if (records.length > RELEASES_KEPT) records.shift();
    releases += 1;
    gainedBytes += gained;
    const kinds = (Object.entries(window.what) as [Released, number][]).map(([kind, count]) => `${kind} x${count}`).join(", ");
    log(`idle-release: ${kinds} gained=${mb(gained)} available=${mb(window.before.available)}->${mb(after.available)} server=${mb(window.before.server)}->${mb(after.server)}`);
  };

  return {
    releasing(what, count = 1) {
      if (!(count > 0)) return;
      byKind[what] += count;
      // A steady run of releases is still measured: a window at its limit is read before another release joins.
      if (open && now() - open.at >= RELEASE_WINDOW_MAX_MS) close();
      if (open) {
        open.what[what] = (open.what[what] ?? 0) + count;
        open.timer.cancel();
        open.timer = later(close, Math.min(RELEASE_SETTLE_MS, RELEASE_WINDOW_MAX_MS - (now() - open.at)));
        return;
      }
      let before: MemoryReading;
      try { before = read(); } catch { return; }
      open = { at: now(), what: { [what]: count }, before, timer: later(close, RELEASE_SETTLE_MS), unfinished: 0, under: {} };
    },
    start(what) {
      this.releasing(what);
      const window = open;
      if (window) { window.unfinished += 1; window.under[what] = (window.under[what] ?? 0) + 1; }
      let ended = false;
      return (released) => {
        if (ended) return;
        ended = true;
        if (!released) byKind[what] = Math.max(0, byKind[what] - 1);
        if (!window || open !== window) return;
        window.unfinished -= 1;
        if ((window.under[what] ?? 0) > 1) window.under[what]! -= 1; else delete window.under[what];
        if (!released) {
          const left = (window.what[what] ?? 0) - 1;
          if (left > 0) window.what[what] = left; else delete window.what[what];
          if (Object.keys(window.what).length === 0) { window.timer.cancel(); open = null; return; }
        }
        // The memory comes back a little after the release ends, not when it began.
        if (window.unfinished === 0) { window.timer.cancel(); window.timer = later(close, Math.max(0, Math.min(RELEASE_SETTLE_MS, RELEASE_WINDOW_MAX_MS - (now() - window.at)))); }
      };
    },
    summary: () => ({ releases, gainedBytes, byKind: { ...byKind }, last: records.at(-1) ?? null, recent: records.slice(-10) }),
    settle: close,
    stop() {
      open?.timer.cancel();
      open = null;
    },
  };
}

/** The server's one record. */
export const idleRelease: IdleRelease = createIdleRelease();
