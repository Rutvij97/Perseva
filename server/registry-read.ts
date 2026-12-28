import { copyFileSync, readFileSync } from "node:fs";

/** A registry file is there and its records can neither be read nor kept: starting would replace them. */
export class RegistryUnreadableError extends Error { name = "RegistryUnreadableError"; }

/**
 * A registry file (the bots, the groups) as a list. A missing file is an empty list. One that is there but does not
 * hold a list is copied aside first, because the next save replaces it: without that copy one damaged byte would
 * cost every record in it. `text` is what was read, present only when the list came from the file. `unreadable` says
 * the file is there but gave no list: an empty list then means "not known", never "none exist".
 * A file that cannot be opened at all (no permission, a disk error), or one that cannot be copied aside, throws:
 * its records may be whole, and a start would save a new list over them.
 */
export function readRegistryList<T>(path: string, now: () => number = Date.now): { list: T[]; text?: string; unreadable?: true } {
  let text: string;
  try { text = readFileSync(path, "utf8"); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return { list: [] };
    throw new RegistryUnreadableError(`Perseva did not start: ${path} is there but could not be read (${code ?? "unknown error"}). Starting would replace it with a new list. Check the file's permissions and the disk, then start again.`, { cause: error });
  }
  try {
    const parsed: unknown = JSON.parse(text);
    // An entry that is not a record (a stray null) is dropped here: every reader takes each entry's fields.
    if (Array.isArray(parsed)) return { list: parsed.filter((one) => one !== null && typeof one === "object" && !Array.isArray(one)) as T[], text };
  } catch {}
  const kept = `${path}.unreadable-${now()}`;
  try { copyFileSync(path, kept); }
  catch (error) {
    throw new RegistryUnreadableError(`Perseva did not start: ${path} does not hold a readable list and could not be copied to ${kept}. Starting would replace it. Copy the file somewhere safe, then start again.`, { cause: error });
  }
  console.error(`store: ${path} is not a readable list; its bytes are kept at ${kept}`);
  return { list: [], unreadable: true };
}
