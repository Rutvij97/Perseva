import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

/** Up to 0.1.166 every Claude tool call left a copy of its result under tool-results/<chat>/<sha256>.txt, which nothing
 * read. Removes those, and leaves the over-budget results an added tool server keeps in the same folders. */
export async function removeOldToolSpills(root: string): Promise<void> {
  for (const chat of await readdir(root).catch(() => [] as string[])) {
    for (const name of await readdir(join(root, chat)).catch(() => [] as string[])) {
      if (/^[0-9a-f]{64}\.txt$/.test(name)) await rm(join(root, chat, name), { force: true }).catch(() => {});
    }
  }
}
