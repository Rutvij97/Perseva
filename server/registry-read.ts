import { copyFileSync, readFileSync } from "node:fs";

/**
 * A registry file (the bots, the groups) as a list. A missing file is an empty list. One that is there but cannot be
 * read as a list is copied aside first, because the next save replaces it: without that copy one damaged byte would
 * cost every record in it. `text` is what was read, present only when the list came from the file. `unreadable` says
 * the file is there but gave no list: an empty list then means "not known", never "none exist".
 */
export function readRegistryList<T>(path: string, now: () => number = Date.now): { list: T[]; text?: string; unreadable?: true } {
  let text: string;
  try { text = readFileSync(path, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") console.error(`store: ${path} could not be read; starting without it`, error);
    return (error as NodeJS.ErrnoException)?.code === "ENOENT" ? { list: [] } : { list: [], unreadable: true };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    // An entry that is not a record (a stray null) is dropped here: every reader takes each entry's fields.
    if (Array.isArray(parsed)) return { list: parsed.filter((one) => one !== null && typeof one === "object" && !Array.isArray(one)) as T[], text };
  } catch {}
  const kept = `${path}.unreadable-${now()}`;
  try { copyFileSync(path, kept); console.error(`store: ${path} is not a readable list; its bytes are kept at ${kept}`); }
  catch (error) { console.error(`store: ${path} is not a readable list and could not be copied aside`, error); }
  return { list: [], unreadable: true };
}
