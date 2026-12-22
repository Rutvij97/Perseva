// Copyright (c) 2026 the Perseva authors.
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

/**
 * Writes `content` to the file `name` in the folder `sub` of `root`, and gives the file's path.
 *
 * `root` is a folder a bot writes to, and the server is the one writing: a link left where the folder or the file goes
 * would have the server write over a file the bot itself cannot reach (another bot's memory, another project's file).
 * So nothing is written through a link: a link or a second name where the file goes is refused, the text is written
 * to a new file beside it that is known to be in the folder, and that file is then moved into place. A write that
 * fails (a full disk) therefore leaves the file as it was. Throws with nothing changed.
 */
/** `write`: the disk's own write, which tests stand in for to make it take less than it is given. */
export function writeContained(root: string, sub: string, name: string, content: string, write: typeof writeSync = writeSync): string {
  const dir = join(realpathSync(root), sub);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  const refused = () => new Error(`${join(sub, name)} could not be written: a link stands where it goes.`);
  if (realpathSync(dir) !== dir) throw refused();
  // What is already there is replaced only when it is a plain file with this one name.
  let there;
  try { there = lstatSync(path, { bigint: true }); } catch { there = undefined; }
  if (there && (!there.isFile() || there.nlink > 1n)) throw refused();
  const draft = join(dir, `.${name}.${randomUUID()}.part`);
  let fd: number;
  try {
    fd = openSync(draft, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
  } catch (error) {
    if (["ELOOP", "EMLINK", "ENXIO", "EEXIST"].includes((error as NodeJS.ErrnoException).code ?? "")) throw refused();
    throw error;
  }
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.nlink > 1n || openedAt(fd, draft, opened) !== draft) throw refused();
    const bytes = Buffer.from(content, "utf8");
    // A write may take only part of what it is given (a disk nearly full); one that takes nothing would never end.
    for (let written = 0; written < bytes.length;) {
      const took = write(fd, bytes, written, bytes.length - written);
      if (took <= 0) throw new Error(`${join(sub, name)} could not be written: the disk took no more of it.`);
      written += took;
    }
    closeSync(fd);
    fd = -1;
    renameSync(draft, path);
  } catch (error) {
    rmSync(draft, { force: true });
    throw error;
  } finally {
    if (fd >= 0) closeSync(fd);
  }
  return join(root, sub, name);
}

/** Where the open file is: as the kernel names it on Linux, elsewhere the path when it still leads to that same file. */
function openedAt(fd: number, path: string, opened: { dev: bigint; ino: bigint }): string | null {
  try {
    return readlinkSync(`/proc/self/fd/${fd}`);
  } catch {
    try {
      const real = realpathSync(path);
      const there = statSync(real, { bigint: true });
      return there.dev === opened.dev && there.ino === opened.ino ? real : null;
    } catch {
      return null;
    }
  }
}
