// Copyright (c) 2026 the Perseva authors.
// Which assistant the person is writing to right now, so that one can look up and listen. Nothing is kept: the signal
// lasts a moment past the last keystroke and never leaves the window.
import { useSyncExternalStore } from "react";

export const LISTENING_MS = 1600;

let writingTo: string | null = null;
let quiet: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const tell = () => { for (const listener of listeners) listener(); };

/** The person typed in this assistant's box. */
export function noteTyping(botId: string | null | undefined): void {
  if (!botId) return;
  clearTimeout(quiet);
  if (writingTo !== botId) { writingTo = botId; tell(); }
  quiet = setTimeout(() => { writingTo = null; tell(); }, LISTENING_MS);
}

export function stopTyping(): void {
  clearTimeout(quiet);
  if (writingTo !== null) { writingTo = null; tell(); }
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Whether the person is writing to this assistant at this moment. */
export function useBeingWrittenTo(botId: string | null | undefined): boolean {
  return useSyncExternalStore(subscribe, () => Boolean(botId) && writingTo === botId, () => false);
}
