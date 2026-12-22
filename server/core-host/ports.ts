// Copyright (c) 2026 the Perseva authors.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import type { ClockPort, FsPort } from "../../core/ports.ts";
import { writeFileAtomic } from "../atomic.ts";

const OWNER_ONLY = 0o600;

function ensureDir(path: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
}

export const nodeFs: FsPort = {
  readText(path) {
    try {
      return readFileSync(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  },
  writeAtomic(path, content) {
    ensureDir(path);
    writeFileAtomic(path, content, { mode: OWNER_ONLY });
  },
  appendText(path, content) {
    ensureDir(path);
    appendFileSync(path, content, { mode: OWNER_ONLY });
  },
};

export const systemClock: ClockPort = { now: () => Date.now() };
