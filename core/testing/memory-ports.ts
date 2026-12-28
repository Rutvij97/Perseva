// Copyright (c) 2026 the Perseva authors.
import type { ClockPort, FsPort } from "../ports.ts";

export interface MemoryFs extends FsPort {
  files: Map<string, string>;
  /** The next write or append throws after writing nothing, as a full disk would. */
  failNextWrite(): void;
}

export function memoryFs(): MemoryFs {
  const files = new Map<string, string>();
  let failing = false;
  const guard = () => {
    if (!failing) return;
    failing = false;
    throw new Error("write failed");
  };
  return {
    files,
    failNextWrite: () => { failing = true; },
    readText: (path) => files.get(path) ?? null,
    writeAtomic: (path, content) => { guard(); files.set(path, content); },
    appendText: (path, content) => { guard(); files.set(path, (files.get(path) ?? "") + content); },
    names: (dir) => [...new Set([...files.keys()].filter((path) => path.startsWith(`${dir}/`)).map((path) => path.slice(dir.length + 1).split("/")[0]!))],
    removeFolder: (path) => { for (const file of files.keys()) if (file.startsWith(`${path}/`)) files.delete(file); },
  };
}

export interface ManualClock extends ClockPort {
  advance(ms: number): void;
  set(at: number): void;
}

export function manualClock(start = Date.UTC(2026, 10, 11, 9, 0, 0)): ManualClock {
  let at = start;
  return { now: () => at, advance: (ms) => { at += ms; }, set: (next) => { at = next; } };
}
