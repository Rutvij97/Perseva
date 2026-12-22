// What a phone's page measures of its own slowness, sent to the person's own server every half minute it has something
// to say (server/routes/speed-log.ts keeps it in the data folder). It exists because a phone's speed cannot be judged
// from a desk: an emulator draws without the phone's graphics chip, and a laptop is not the phone. Timings and counts
// only: no text of a message, a name or a file ever goes into a row.
//
// A row is one of: "load" (the page's first load), "stall" (the page did nothing else for that long), "input" (a tap or
// a key that took over a tenth of a second to show its result, with how long it waited and how long its own work took),
// "request" (a call to the server that took over 300 ms, by its path with ids taken out), "scroll" (one stretch of
// scrolling: frames drawn, how many were late, the worst gap), and "page" (how much is on the page).
import { plainPath } from "../../shared/speed-log";

type Row = Record<string, number | string>;

const SEND_MS = 30_000;
const MAX_ROWS = 200;

export { plainPath };

export function startSpeedLog(): void {
  if (typeof window === "undefined" || typeof PerformanceObserver === "undefined" || !window.matchMedia?.("(pointer: coarse)").matches) return;
  const rows: Row[] = [];
  const add = (row: Row) => { if (rows.length < MAX_ROWS && !refused) rows.push({ ...row, at: Math.round(performance.now()) }); };
  const watch = (type: string, each: (entry: PerformanceEntry) => void, more: Record<string, unknown> = {}) => {
    try {
      new PerformanceObserver((list) => { for (const entry of list.getEntries()) each(entry); }).observe({ type, buffered: true, ...more });
    } catch { /* this browser does not measure that */ }
  };
  watch("longtask", (entry) => add({ k: "stall", ms: entry.duration }));
  watch("event", (entry) => {
    const event = entry as PerformanceEntry & { processingStart: number; processingEnd: number };
    add({ k: "input", type: entry.name, ms: entry.duration, waited: event.processingStart - entry.startTime, work: event.processingEnd - event.processingStart });
  }, { durationThreshold: 104 });
  watch("resource", (entry) => {
    const resource = entry as PerformanceResourceTiming;
    if (entry.duration < 300 || !entry.name.includes("/api/") || entry.name.includes("/api/speed-log") || entry.name.includes("/api/events")) return;
    add({ k: "request", path: plainPath(entry.name), ms: entry.duration, bytes: resource.encodedBodySize, firstByte: resource.responseStart - resource.requestStart });
  });
  watch("navigation", (entry) => {
    const page = entry as PerformanceNavigationTiming;
    add({ k: "load", ms: page.loadEventEnd || page.duration, ready: page.domContentLoadedEventEnd, firstByte: page.responseStart });
  });

  // One row for each stretch of scrolling: a frame over 34 ms is one a person sees as a stutter.
  let scrolling = false;
  window.addEventListener("scroll", () => {
    if (scrolling) return;
    scrolling = true;
    let frames = 0, late = 0, worst = 0, last = performance.now();
    const until = last + 1000;
    const frame = (now: number) => {
      const gap = now - last;
      last = now;
      frames += 1;
      if (gap > 34) late += 1;
      worst = Math.max(worst, gap);
      if (now < until) return void requestAnimationFrame(frame);
      scrolling = false;
      if (late > 0) add({ k: "scroll", frames, late, worst });
    };
    requestAnimationFrame(frame);
  }, { capture: true, passive: true });

  let refused = false;
  const send = () => {
    // A session the server takes no timings from (a chat-only phone) stops measuring rather than send what is thrown away.
    if (refused) { rows.length = 0; return; }
    if (rows.length === 0) return;
    const device = {
      ua: (navigator.userAgent.match(/Android [\d.]+|iPhone OS [\d_]+|Chrome\/\d+/g) ?? []).join(" ").slice(0, 80),
      cores: navigator.hardwareConcurrency ?? 0, memoryGb: (navigator as { deviceMemory?: number }).deviceMemory ?? 0,
      width: window.innerWidth, height: window.innerHeight, scale: window.devicePixelRatio,
    };
    const page = { k: "page", elements: document.getElementsByTagName("*").length, moving: document.getAnimations?.().length ?? 0 };
    const body = JSON.stringify({ device, rows: [...rows.splice(0), page] });
    // Left to finish by itself when the page is being put away.
    void fetch("/api/speed-log", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true, credentials: "same-origin" })
      .then((response) => { if (response.status === 401 || response.status === 403) refused = true; }, () => undefined);
  };
  setInterval(send, SEND_MS);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") send(); });
}
