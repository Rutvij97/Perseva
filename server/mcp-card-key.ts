// Copyright (c) 2026 the Perseva authors.
// The key a server card's `targetHash` is made with. The card is stored, synced to phones and visible to teammates, so
// a plain hash of the saved server would let a reader guess a secret in it offline; made with a key only this server
// holds, the hash can cover the whole server. Kept in the data folder so a card still answers after a restart; a lost
// key only makes the open cards say the server changed.
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "./atomic.ts";

const FILE = "mcp-card.key";
const keys = new Map<string, string>();

export function mcpCardKey(dataDir: string): string {
  let key = keys.get(dataDir);
  if (key) return key;
  const file = join(dataDir, FILE);
  try {
    key = readFileSync(file, "utf8").trim();
  } catch {
  }
  if (!key || !/^[0-9a-f]{64}$/u.test(key)) {
    key = randomBytes(32).toString("hex");
    mkdirSync(dataDir, { recursive: true });
    writeFileAtomic(file, `${key}\n`, { mode: 0o600 });
  }
  keys.set(dataDir, key);
  return key;
}
