// Copyright (c) 2026 the Perseva authors.
// The same call, failing the same way, three times running, is not run a fourth time: the model is told to change
// approach instead. This is about one tool call, and is separate from a goal's own guard against making no progress.

export const REPEAT_LIMIT = 3;
const CLASS_CHARS = 160;

/** Arguments as one line whatever order they were given in. */
export function sameArguments(value: unknown): string {
  const ordered = (input: unknown): unknown => Array.isArray(input) ? input.map(ordered)
    : input && typeof input === "object" ? Object.fromEntries(Object.entries(input as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, inner]) => [key, ordered(inner)]))
    : input;
  return JSON.stringify(ordered(value)) ?? "";
}

/** A failure's text without what changes from one try to the next: numbers, refs, tab names, addresses. */
export function failureClass(text: string): string {
  return (text.split("\n")[0] ?? "")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "<address>")
    .replace(/\b[et]\d+\b/g, "<id>")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ").trim().slice(0, CLASS_CHARS);
}

export class RepeatGuard {
  #last: { call: string; failure: string; said: string; count: number } | null = null;

  /** Before a call runs: what to answer instead, when this exact call has just failed the same way `REPEAT_LIMIT` times. */
  refusal(tool: string, args: unknown): string | null {
    const last = this.#last;
    if (!last || last.count < REPEAT_LIMIT || last.call !== `${tool}\n${sameArguments(args)}`) return null;
    return `This exact call has failed ${last.count} times running in the same way (${last.said}), so it was not run again. Change something first: other arguments, a fresh snapshot, another page, or another route to the same end.`;
  }

  /** After a call ran. Anything but the same call failing the same way starts the count again. */
  note(tool: string, args: unknown, outcome: { failed: boolean; text: string }): void {
    if (!outcome.failed) { this.#last = null; return; }
    const call = `${tool}\n${sameArguments(args)}`, failure = failureClass(outcome.text);
    if (this.#last && this.#last.call === call && this.#last.failure === failure) this.#last.count++;
    else this.#last = { call, failure, said: (outcome.text.split("\n")[0] ?? "").slice(0, 200), count: 1 };
  }

  clear(): void {
    this.#last = null;
  }
}
