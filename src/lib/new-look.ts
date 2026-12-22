import { useSyncExternalStore } from "react";

import { CHAT_WIDTH_KEY } from "./chat-width";
import { FONT_KEY } from "./fonts";
import { ADVANCED_MODE_KEY, setAdvancedMode, settleAdvancedModeDefault } from "./interface-mode";
import { localStore, storageWatch } from "./local-choice";
import { hasPriorRun } from "./prior-run";
import { RUN_CARD_KEY } from "./run-card-preferences";
import { SIMPLE_ONLY } from "./simple-only";
import { SHOW_THREADS_KEY } from "./thread-preferences";
import { WEB_PANELS_KEY } from "./web-panel-preferences";

/** What this browser's mode was when Simple became the only one: "due" (Advanced; the one-time notice is owed), "seen"
 * (Advanced; it was closed) or "none" (Simple, or a new install). Absent until a Simple-only app first booted here. */
export const NEW_LOOK_KEY = "omb-new-look";

/** Device settings only Advanced mode could change: each goes back to its default once. The sidebar's are spelled out,
 * since importing its module would put zod in the first page's bundle. */
export const ADVANCED_ONLY_PREFS = [FONT_KEY, CHAT_WIDTH_KEY, SHOW_THREADS_KEY, RUN_CARD_KEY, WEB_PANELS_KEY,
  "perseva.sidebarToolsLayout", "perseva.pinnedCircles", "perseva.universalPins"];

/** "due" once a browser that was on Advanced is put back on it, until the word that Advanced is back is closed ("seen"). */
export const ADVANCED_BACK_KEY = "omb-advanced-back";

/** Where this page cannot write its storage, its memory stands in, so a notice still closes for the session. */
const seenHere = new Set<string>();
const watch = storageWatch([NEW_LOOK_KEY, ADVANCED_BACK_KEY]);

export function settleInterfaceMode(): void {
  try {
    const store = localStore();
    const look = store?.getItem(NEW_LOOK_KEY);
    if (!SIMPLE_ONLY) {
      // Switched back: the mode this browser had before its key was retired, and once, word that Advanced is back.
      if (store && look && store.getItem(ADVANCED_MODE_KEY) == null) {
        const advanced = look === "due" || look === "seen";
        if (advanced && store.getItem(ADVANCED_BACK_KEY) == null) store.setItem(ADVANCED_BACK_KEY, "due");
        setAdvancedMode(advanced);
      }
      settleAdvancedModeDefault();
      return;
    }
    if (!store) return;
    if (look == null) {
      const stored = store.getItem(ADVANCED_MODE_KEY);
      const advanced = stored === "1" || (stored == null && hasPriorRun(store));
      for (const key of ADVANCED_ONLY_PREFS) store.removeItem(key);
      store.setItem(NEW_LOOK_KEY, advanced ? "due" : "none");
    }
    store.removeItem(ADVANCED_MODE_KEY);
  } catch {
  }
}

function due(key: string): boolean {
  if (seenHere.has(key)) return false;
  try {
    return localStore()?.getItem(key) === "due";
  } catch {
    return false;
  }
}

function markSeen(key: string): void {
  try {
    localStore()?.setItem(key, "seen");
  } catch {
    seenHere.add(key);
  }
  watch.notify();
}

export const newLookDue = (): boolean => due(NEW_LOOK_KEY);
export const markNewLookSeen = (): void => markSeen(NEW_LOOK_KEY);
export const advancedBackDue = (): boolean => due(ADVANCED_BACK_KEY);
export const markAdvancedBackSeen = (): void => markSeen(ADVANCED_BACK_KEY);

/** Owed in this browser and not yet closed, in this tab or another. */
export function useNewLookDue(): boolean {
  return useSyncExternalStore(watch.subscribe, newLookDue, () => false);
}

export function useAdvancedBackDue(): boolean {
  return useSyncExternalStore(watch.subscribe, advancedBackDue, () => false);
}
