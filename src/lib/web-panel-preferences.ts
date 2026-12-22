import { useSyncExternalStore } from "react";

import { localStore, storageWatch } from "./local-choice";
import { parseWebPanels, type WebPanel } from "./web-panels";

export const WEB_PANELS_KEY = "omb-web-panels";

// Same shape as thread-preferences: a renderer preference that survives
// blocked storage for this session and follows other windows' edits.
let sessionPanels: WebPanel[] | undefined;
let cachedRaw: string | null | undefined;
let cachedPanels: WebPanel[] = [];
let writeFailed = false;
const watch = storageWatch([WEB_PANELS_KEY], () => { sessionPanels = undefined; });
const NONE: WebPanel[] = [];

function readPanels(): WebPanel[] {
  if (sessionPanels !== undefined) return sessionPanels;
  let raw: string | null = null;
  try {
    raw = localStore()?.getItem(WEB_PANELS_KEY) ?? null;
  } catch {
    return NONE;
  }
  // useSyncExternalStore needs a stable snapshot for an unchanged value.
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedPanels = parseWebPanels(raw);
  }
  return cachedPanels;
}

export function setWebPanels(panels: readonly WebPanel[]): void {
  const raw = JSON.stringify(panels);
  sessionPanels = parseWebPanels(raw);
  try {
    localStore()?.setItem(WEB_PANELS_KEY, raw);
    writeFailed = false;
  } catch {
    // Kept for this session when storage is full or blocked.
    writeFailed = true;
  }
  watch.notify();
}

/** The stored list as it is now, including another window's edit whose storage event hasn't arrived yet: base an edit on this, not on a rendered snapshot. */
export function latestWebPanels(): readonly WebPanel[] {
  if (!writeFailed) {
    try {
      const store = localStore();
      if (store) return parseWebPanels(store.getItem(WEB_PANELS_KEY));
    } catch {
      // Blocked storage: fall back to this session's list.
    }
  }
  return readPanels();
}

export function useWebPanels(): WebPanel[] {
  return useSyncExternalStore(watch.subscribe, readPanels, () => NONE);
}
