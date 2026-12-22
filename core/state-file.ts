// Copyright (c) 2026 the Perseva authors.
import type { FsPort } from "./ports.ts";

/** Reads a state file the harness keeps. A file that is there but cannot be used (cut short, hand-edited wrongly, or
 * written by a newer version) is copied beside itself before anything is written over it, so starting empty never
 * destroys what was there. Undefined when there is no file or it cannot be used. */
export function readState<T>(fs: FsPort, path: string, accept: (data: unknown) => T | undefined): T | undefined {
  const text = fs.readText(path);
  if (text === null || !text.trim()) return undefined;
  let state: T | undefined;
  try {
    state = accept(JSON.parse(text));
  } catch {
    state = undefined;
  }
  if (state === undefined) {
    try {
      fs.writeAtomic(`${path}.unreadable`, text);
    } catch {
      // Keeping the copy is a courtesy to whoever repairs the file; failing at it must not stop the app from starting.
    }
  }
  return state;
}
