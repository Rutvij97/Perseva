// Copyright (c) 2026 the Perseva authors.
// A conversation's delete saves the registry (bots.json, groups.json) inside the database transaction that removes its
// rows, so a failed save removes nothing. The other way round is not covered by that: the registry is saved, and the app
// dies or the disk fills before the rows' removal is committed. The conversation is then gone from the app with its whole
// transcript still in the database. So the ids are noted here first and cleared once the rows are gone; ids still noted
// at the next start are finished then (message-db.ts `finishThreadDeletes`).
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";

const file = () => join(DATA_DIR, "thread-deletes.json");

/** The ids of deletes that were started and not yet seen through. */
export function unfinishedThreadDeletes(): string[] {
  try {
    const ids: unknown = JSON.parse(readFileSync(file(), "utf8"));
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function write(ids: string[]): void {
  if (ids.length) writeFileAtomic(file(), JSON.stringify(ids), { mode: 0o600 });
  else rmSync(file(), { force: true });
}

export function noteThreadDeletes(ids: readonly string[]): void {
  write([...new Set([...unfinishedThreadDeletes(), ...ids])]);
}

export function clearThreadDeletes(ids: readonly string[]): void {
  const done = new Set(ids);
  write(unfinishedThreadDeletes().filter((id) => !done.has(id)));
}
