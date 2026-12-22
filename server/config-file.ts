// Copyright (c) 2026 the Perseva authors.
import { readFileSync } from "node:fs";

import { writeFileAtomic } from "./atomic.ts";
import { parseJson, type JsonObject } from "./schema.ts";

/** What the settings file holds, for a save to add to. A save writes the whole file, so a file that is there but cannot be
 * read is not saved over (the save fails), and one that does not parse is first kept beside it under another name:
 * keys and engines typed in by hand are not lost to one stray comma. */
export function savedConfigOrKeptAside(path: string): JsonObject {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`The settings file could not be read (${(error as NodeJS.ErrnoException).code ?? "error"}), so nothing was saved.`);
  }
  let parsed: unknown;
  try { parsed = parseJson(raw); } catch { /* not JSON */ }
  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as JsonObject;
  if (raw.trim()) {
    const kept = `${path}.unreadable-${Date.now()}`;
    writeFileAtomic(kept, raw, { mode: 0o600 });
    console.warn(`config: ${path} could not be understood; it is kept as ${kept} and a new one is written`);
  }
  return {};
}
