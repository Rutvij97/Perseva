// Copyright (c) 2026 the Perseva authors.
/** The name of today's usage ledger: the governor counts by the person's own day, not by UTC's. */
export function ledgerDay(now = Date.now(), offsetMinutes = -new Date(now).getTimezoneOffset()): string {
  return new Date(now + offsetMinutes * 60_000).toISOString().slice(0, 10);
}
