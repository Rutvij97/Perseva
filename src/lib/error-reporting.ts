// Copyright (c) 2026 the Perseva authors.
// Tells the server what this page saw fail, so it reaches the owner's own list of errors and, unless they switched it
// off, whoever maintains this edition. The server scrubs and bounds every report; what leaves the browser is the
// error's name, message and stack and nothing of the page.

const PATH = "/api/harness/errors";
/** A page that keeps failing says so a few times, not forever. */
export const REPORTS_PER_PAGE = 20;

/** Failures that say nothing about this app: a network that dropped, a request the page itself gave up, a browser's
 * own layout notice, a script from another origin whose error the browser hides. */
const NOT_OURS = [
  /^ResizeObserver loop/i,
  /^Script error\.?$/i,
  /Failed to fetch|Load failed|NetworkError|network error/i,
  /The (?:user|operation was) aborted|AbortError|signal is aborted/i,
];

export interface PageFailure { name: string; message: string; stack: string[] }

/** What to report for something thrown or rejected; null for what is not worth a report. */
export function pageFailure(thrown: unknown): PageFailure | null {
  const error = thrown instanceof Error ? thrown : null;
  const message = (error ? error.message : typeof thrown === "string" ? thrown : "").trim();
  const name = error?.name || "Error";
  if (!message || name === "AbortError" || NOT_OURS.some((pattern) => pattern.test(message))) return null;
  const stack = (error?.stack ?? "").split("\n").map((line) => line.trim()).filter((line) => line.startsWith("at ")).slice(0, 30);
  return { name, message: message.slice(0, 2_000), stack };
}

export interface ErrorReporter {
  /** Sends one failure, once for each distinct failure and at most REPORTS_PER_PAGE in the life of the page. */
  report(thrown: unknown): void;
}

export function createErrorReporter(send: (body: string) => void): ErrorReporter {
  const told = new Set<string>();
  return {
    report(thrown) {
      const failure = pageFailure(thrown);
      if (!failure || told.size >= REPORTS_PER_PAGE) return;
      const key = `${failure.name}\n${failure.message}\n${failure.stack[0] ?? ""}`;
      if (told.has(key)) return;
      told.add(key);
      send(JSON.stringify({ place: "browser", ...failure }));
    },
  };
}

const post = (body: string): void => {
  // A report must never become a failure of its own, and must still leave while the page is going away.
  void fetch(PATH, { method: "POST", headers: { "content-type": "application/json" }, body, credentials: "same-origin", keepalive: true }).catch(() => {});
};

let reporter: ErrorReporter | null = null;

/** Reports what the page throws from here on: uncaught errors and promises nothing handled. */
export function reportPageFailures(target: Pick<Window, "addEventListener"> = window, send: (body: string) => void = post): ErrorReporter {
  reporter = createErrorReporter(send);
  target.addEventListener("error", (event) => reporter?.report((event as ErrorEvent).error ?? (event as ErrorEvent).message));
  target.addEventListener("unhandledrejection", (event) => reporter?.report((event as PromiseRejectionEvent).reason));
  return reporter;
}

/** A failure an error boundary caught, which the browser's own events never see. */
export function reportCaughtFailure(thrown: unknown): void {
  reporter?.report(thrown);
}
