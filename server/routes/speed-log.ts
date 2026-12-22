// Copyright (c) 2026 the Perseva authors.
// POST /api/speed-log: what a phone's page measured of its own slowness (a stall, a slow tap, a slow request), kept as
// lines in a file in the data folder for whoever looks after this server. Timings and counts only: the page sends no
// words from a conversation, and anything that is not a number or a short plain word is dropped here as well.
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

import { plainPath, SPEED_ROW_KINDS } from "../../shared/speed-log.ts";
import { DATA_DIR } from "../config.ts";
import { PASS, type RouteHandler } from "./table.ts";

export const SPEED_LOG_MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 200;
/** The measures the page sends. A number under any other name is dropped: the name itself could be a client's words. */
const NUMBERS = new Set(["at", "ms", "waited", "work", "bytes", "firstByte", "ready", "frames", "late", "worst", "elements", "moving", "cores", "memoryGb", "width", "height", "scale"]);
/** The kinds of input the browser times. Any other word is kept only as "other". */
const INPUT_KINDS = new Set(["pointerdown", "pointerup", "click", "dblclick", "keydown", "keyup", "keypress", "mousedown", "mouseup", "touchstart", "touchend", "input", "beforeinput", "contextmenu", "auxclick", "dragstart", "dragend", "drop", "compositionstart", "compositionend"]);
/** The only words a row or a device may carry, each in the one shape the page sends it in. A short word that is not
 * one of these could be a client's name, so no other text is kept, however short. */
const TEXT: Record<string, (text: string) => string | null> = {
  k: (text) => (SPEED_ROW_KINDS.includes(text) ? text : null),
  type: (text) => (INPUT_KINDS.has(text) ? text : /^[a-z]{2,24}$/.test(text) ? "other" : null),
  path: (text) => (text.startsWith("/api/") ? plainPath(text) : null),
  ua: (text) => (/^(?:(?:Android [\d.]+|iPhone OS [\d_]+|Chrome\/\d+)(?: |$)){1,6}$/.test(text) ? text : null),
};

/** A row or a device as kept: numbers, and the few words above. */
export function plainFields(value: unknown): Record<string, number | string> {
  const kept: Record<string, number | string> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return kept;
  for (const [key, field] of Object.entries(value).slice(0, 16)) {
    if (typeof field === "number" && Number.isFinite(field)) { if (NUMBERS.has(key)) kept[key] = Math.round(field * 10) / 10; }
    else if (typeof field === "string") { const text = Object.hasOwn(TEXT, key) ? TEXT[key]!(field) : null; if (text !== null) kept[key] = text; }
  }
  return kept;
}

export function speedLogRoutes(dataDir: string = DATA_DIR, now: () => number = Date.now): RouteHandler {
  const file = join(dataDir, "speed-log.jsonl");
  return async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/speed-log" || method !== "POST") return PASS;
    const body = await readBody(req, 64 * 1024).catch(() => null) as { device?: unknown; rows?: unknown } | null;
    const rows = Array.isArray(body?.rows) ? body.rows.slice(0, MAX_ROWS).map(plainFields).filter((row) => Object.keys(row).length > 0) : [];
    if (rows.length === 0) return json(res, 200, { kept: 0 });
    try {
      mkdirSync(dataDir, { recursive: true });
      // One older file is kept: enough to compare a day with the day before, and never more than twice the limit on disk.
      if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > SPEED_LOG_MAX_BYTES) renameSync(file, `${file}.1`);
      appendFileSync(file, `${JSON.stringify({ at: now(), device: plainFields(body?.device), rows })}\n`, { mode: 0o600 });
    } catch {
      return json(res, 200, { kept: 0 });
    }
    return json(res, 200, { kept: rows.length });
  };
}
