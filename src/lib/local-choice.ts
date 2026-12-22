import { useSyncExternalStore } from "react";

/** This browser's storage, or nothing where the page is refused one. */
export function localStore(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Tells its listeners when one of `keys` changes in another window, and when this window calls `notify`. */
export function storageWatch(keys: readonly string[], changedElsewhere: () => void = () => {}) {
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of listeners) listener();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && !keys.includes(event.key)) return;
    if (event.storageArea && event.storageArea !== localStore()) return;
    changedElsewhere();
    notify();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
  };
  return { subscribe, notify };
}

/** One choice kept in this browser. Where storage refuses the write the choice still holds for the session, and the
 * same choice made in another window is followed. `parse` reads what is stored; where reading throws, and where
 * there is no browser, `fallback` answers. */
export function localChoice<T>(
  key: string,
  parse: (stored: string | null | undefined, store: Storage | undefined) => T,
  format: (choice: T) => string,
  fallback: () => T,
) {
  let session: { choice: T } | undefined;
  const watch = storageWatch([key], () => { session = undefined; });
  const read = (): T => {
    if (session) return session.choice;
    try {
      const store = localStore();
      return parse(store?.getItem(key), store);
    } catch {
      return fallback();
    }
  };
  const set = (choice: T): void => {
    session = { choice };
    try {
      const store = localStore();
      const value = format(choice);
      store?.setItem(key, value);
      // Once it is stored for certain the stored value answers, so a later change from elsewhere is seen.
      if (store?.getItem(key) === value) session = undefined;
    } catch {
    }
    watch.notify();
  };
  const use = (server: () => T = fallback): T => useSyncExternalStore(watch.subscribe, read, server);
  return { read, set, use, subscribe: watch.subscribe };
}

/** An on/off choice, which is `initially` until someone chooses. */
export const localSwitch = (key: string, initially: boolean) =>
  localChoice<boolean>(key, (stored) => (initially ? stored !== "0" : stored === "1"), (on) => (on ? "1" : "0"), () => initially);
