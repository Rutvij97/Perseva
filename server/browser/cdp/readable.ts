// Copyright (c) 2026 the Perseva authors.
// When a page is worth reading. The browser's `load` event is the wrong answer in both directions: a page built by
// its own scripts has fired it before it has drawn anything, and a page with one slow advert has not fired it long
// after everything a reader wants is there. So the page is watched instead: it is readable once what it shows has
// stopped changing and the network has gone quiet, and it is read anyway, and said to be still loading, when that
// has not happened within the time allowed.

/** What `untilReadable` needs of a page; a test gives it a scripted one. */
export interface ReadableProbe {
  /** Whether the current document has reached this lifecycle event of Chrome's ("load", "networkIdle"). */
  saw(event: string): boolean;
  /** What the page shows right now, as the length of its text and the number of things on it to act on; null when it cannot be asked. */
  measure(): Promise<{ text: number; controls: number } | null>;
  /** Requests the page has sent and not had answered. */
  pending(): number;
  /** True while nothing on the page can run or be asked, as behind a dialog the page opened: watching it is no use. */
  blocked?(): boolean;
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface ReadableOptions {
  /** The longest to watch for, from the call. */
  capMs: number;
  /** Time between two looks at the page. */
  stepMs?: number;
}

export interface Readable {
  /** False when the time ran out while the page was still changing or had shown nothing. */
  settled: boolean;
  waitedMs: number;
  /** Which rule ended the watch: the network went quiet, the page had loaded with a page's worth of text, it stood
   * still though the network never went quiet, the time ran out, or the page could not be asked. */
  by: "quiet-network" | "loaded" | "still" | "cap" | "unreadable";
}

export const READABLE_CAP_MS = 6_000;
export const READABLE_STEP_MS = 120;
/** How long the page must have stood still once the network is quiet. */
export const QUIET_MS = 250;
/** How long it must have stood still once it has loaded with a page's worth of text, the network still busy. */
export const LOADED_QUIET_MS = 800;
/** How long it must have stood still when the network never goes quiet (a page that keeps a connection open). */
export const BUSY_QUIET_MS = 1_500;
/** Less text than this is a page that may not have drawn itself yet: standing still proves nothing. */
export const THIN_TEXT = 200;
/** This much text on a page that has loaded is a page, not a shell waiting for its content. */
export const FULL_TEXT = 1_500;

/** The measure of a page as one line, for a script to return. */
export const MEASURE_PAGE = `(() => {
  const body = document.body;
  return body ? body.innerText.length + "/" + document.querySelectorAll("a[href],button,input,select,textarea,[role=button],[role=link]").length : "0/0";
})()`;

export function parseMeasure(value: unknown): { text: number; controls: number } | null {
  const found = typeof value === "string" ? /^(\d+)\/(\d+)$/.exec(value) : null;
  return found ? { text: Number(found[1]), controls: Number(found[2]) } : null;
}

/** Watches the page until it is worth reading, or `capMs` has gone by. Never throws: a page that cannot be asked is read as it is. */
export async function untilReadable(probe: ReadableProbe, { capMs, stepMs = READABLE_STEP_MS }: ReadableOptions): Promise<Readable> {
  const started = probe.now();
  const waited = () => probe.now() - started;
  let last: string | null = null;
  let changedAt = started;
  let busyAt = started;
  for (;;) {
    // Not held back for DOMContentLoaded: a page sent in a stream is all there long before its document ends.
    if (probe.blocked?.()) return { settled: false, waitedMs: waited(), by: "unreadable" };
    if (probe.pending() > 0) busyAt = probe.now();
    const measure = await probe.measure().catch(() => null);
    if (measure) {
      const key = `${measure.text}/${measure.controls}`;
      if (key !== last) { last = key; changedAt = probe.now(); }
      const still = probe.now() - changedAt;
      const loaded = probe.saw("load");
      if (probe.pending() > 0) busyAt = probe.now();
      // Chrome's own word for a quiet network comes half a second late; a loaded page with nothing in flight is quiet now.
      // Its "almost idle" is no use here: it allows two requests in flight, and one is all a page needs to fetch its content.
      const quiet = probe.saw("networkIdle") || (loaded && probe.now() - busyAt >= QUIET_MS);
      if (quiet && still >= QUIET_MS) return { settled: true, waitedMs: waited(), by: "quiet-network" };
      if (loaded && measure.text >= FULL_TEXT && still >= LOADED_QUIET_MS) return { settled: true, waitedMs: waited(), by: "loaded" };
      if (measure.text >= THIN_TEXT && still >= BUSY_QUIET_MS) return { settled: true, waitedMs: waited(), by: "still" };
    } else if (probe.saw("load")) {
      return { settled: false, waitedMs: waited(), by: "unreadable" };
    }
    if (waited() + stepMs > capMs) return { settled: false, waitedMs: waited(), by: "cap" };
    await probe.sleep(stepMs);
  }
}
