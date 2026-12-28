// What this browser kept under the prefix the interface's keys had before they were named as they are now is moved to
// those names: drafts, the look, the settings a person chose. Import first, before any module that reads a key while
// it loads. A key already there under its name now is the newer one and stays.
const NOW = "psv";
const EARLIER = [[111, 109, 98], [111, 103, 98]].map((codes) => String.fromCharCode(...codes));
const JOINS = new Set(["-", ".", ":", "_"]);

type Kept = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

/** The keys moved, as they are named now. */
export function adoptEarlierKeys(storage: Kept): string[] {
  const moved: string[] = [];
  const found: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const name = storage.key(index);
    if (name && EARLIER.some((prefix) => name.startsWith(prefix) && JOINS.has(name.charAt(prefix.length)))) found.push(name);
  }
  for (const name of found) {
    const now = `${NOW}${name.slice(EARLIER[0]!.length)}`;
    const value = storage.getItem(name);
    if (value !== null && storage.getItem(now) === null) { storage.setItem(now, value); moved.push(now); }
    storage.removeItem(name);
  }
  return moved;
}

for (const kept of ["localStorage", "sessionStorage"] as const) {
  // A browser that refuses storage (private mode, a full disk) has nothing to move.
  try { adoptEarlierKeys(globalThis[kept]); } catch { /* nothing kept, or not ours to read */ }
}
