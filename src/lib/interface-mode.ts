import { useSyncExternalStore } from "react";

import { localChoice, localStore } from "./local-choice";
import { hasPriorRun } from "./prior-run";
import { SIMPLE_ONLY } from "./simple-only";

export const ADVANCED_MODE_KEY = "omb-advanced-mode";

const choice = localChoice<boolean>(
  ADVANCED_MODE_KEY,
  (stored, store) => (stored === "1" ? true : stored === "0" ? false : hasPriorRun(store)),
  (on) => (on ? "1" : "0"),
  () => false,
);

export const readAdvancedMode = (): boolean => !SIMPLE_ONLY && choice.read();

export function settleAdvancedModeDefault(): void {
  try {
    if (localStore()?.getItem(ADVANCED_MODE_KEY) == null) setAdvancedMode(readAdvancedMode());
  } catch {
  }
}

export function setAdvancedMode(enabled: boolean): void {
  if (!SIMPLE_ONLY) choice.set(enabled);
}

export function useAdvancedMode(): boolean {
  return useSyncExternalStore(choice.subscribe, readAdvancedMode, () => false);
}
