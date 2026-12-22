// Where a hosted workspace kept each audience's engine state: one folder per audience (audience.ts) under the data
// folder. Nothing starts engines in those folders any more; what remains tells whether an engine account's own folder
// sits in one, which decides who may read that account (engine-limits.ts).
import { join, resolve } from "node:path";

import type { Audience } from "../audience.ts";
import { audienceBrowserSuffix } from "../browser/audience.ts";

const ENGINE_HOMES_DIR = "engine-homes";

/** `team`, `room-<16 hex>` or `member-<16 hex>`: the browsers' keys, short enough for a socket path inside the home. */
export function audienceHomeKey(audience: Audience): string {
  return audience === "team" ? "team" : audienceBrowserSuffix(audience).slice(2);
}

export function engineHomesRoot(dataDir: string): string {
  return join(resolve(dataDir), ENGINE_HOMES_DIR);
}
