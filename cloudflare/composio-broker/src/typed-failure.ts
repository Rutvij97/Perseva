// Copyright (c) 2026 the Perseva authors.
// A connected app's call that fails before the app answers (the service refuses, is rate limited, is down, or cannot
// be reached) would reach the bot as a bare HTTP error from its tool, with nothing to choose a next step by.
// Such a failure of a `tools/call` is answered here as that call's own result, saying which kind it was.

export type FailureKind = "quota" | "blocked" | "transient";

export interface TypedFailure {
  ok: false;
  kind: FailureKind;
  /** Seconds to wait before the same call may work, when the service said. */
  retry_after?: number;
  message: string;
}

export const RETRY_AFTER_MAX_S = 24 * 60 * 60;

/** `Retry-After` as whole seconds from now: it is either a count of seconds or a date. */
export function retryAfterSeconds(header: string | null, now = Date.now()): number | undefined {
  const value = header?.trim();
  if (!value) return undefined;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - now) / 1000);
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, RETRY_AFTER_MAX_S) : undefined;
}

const SAYS: Record<FailureKind, (retryAfter?: number) => string> = {
  quota: (retryAfter) => `The connected-apps service is rate limited or out of quota. Use another source, or do your other items first${retryAfter ? `; this call may work again in ${retryAfter} seconds` : ""}. Do not repeat it in a loop.`,
  blocked: () => "The connected-apps service refused this call. That is not a sign-in the person can fix in this chat: use another route for this item, and say plainly that connected apps are unavailable if nothing else works.",
  transient: () => "The connected-apps service did not answer. Try this call once more; if it fails again, use another route.",
};

/**
 * The kind of a failed relay, by the status the service gave; `0` is no answer at all. Null for a status that is not
 * a failure of the service: a 404 or 410 is how a client learns its session is gone and must start again, and a 4xx
 * about the request itself is the caller's to read as it is.
 */
export function failureOf(status: number, retryAfter: string | null = null, now = Date.now()): TypedFailure | null {
  const kind: FailureKind | null = status === 429 || status === 402 ? "quota"
    : status === 401 || status === 403 ? "blocked"
    : status === 0 || status === 408 || status === 425 || status >= 500 ? "transient"
    : null;
  if (!kind) return null;
  const wait = kind === "quota" ? retryAfterSeconds(retryAfter, now) : undefined;
  return { ok: false, kind, ...(wait ? { retry_after: wait } : {}), message: SAYS[kind](wait) };
}

/** The id of the one tool call a request body carries; null for anything else (a list, a batch, a notification). */
export function toolCallId(body: ArrayBuffer | Uint8Array): string | number | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const { method, id } = parsed as { method?: unknown; id?: unknown };
  return method === "tools/call" && (typeof id === "string" || (typeof id === "number" && Number.isFinite(id))) ? id : null;
}

/** The failure as the call's result: an error result a model reads, with the same fields first as one line of JSON. */
export function failedToolResult(id: string | number, failure: TypedFailure): Response {
  const { message, ...fields } = failure;
  return new Response(JSON.stringify({
    jsonrpc: "2.0", id,
    result: { isError: true, content: [{ type: "text", text: `${JSON.stringify(fields)}\n${message}` }] },
  }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
