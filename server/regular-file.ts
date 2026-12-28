// Copyright (c) 2026 the Perseva authors.
import { closeSync, constants, fstatSync, openSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { sep } from "node:path";

export type RegularFileRefusal = "not-a-file" | "too-large";

/** Thrown for a path that is no ordinary file, or one over the size asked for. */
export class RegularFileError extends Error {
  readonly refusal: RegularFileRefusal;
  readonly bytes?: number;
  constructor(refusal: RegularFileRefusal, bytes?: number) {
    super(refusal === "too-large" ? "the file is too large to read here" : "the path is not an ordinary file");
    this.refusal = refusal;
    if (bytes !== undefined) this.bytes = bytes;
  }
}

/** Whether the file open as `fd` is inside `root`. A folder on the way to `path` can be swapped for a link between a
 * check of it and the open, which the open's own no-follow does not see. Linux names the opened file itself; other
 * systems check that the path resolves inside `root` to the very file that was opened. */
export function openedWithin(fd: number, path: string, root: string): boolean {
  try {
    let real: string;
    try {
      real = readlinkSync(`/proc/self/fd/${fd}`);
    } catch {
      real = realpathSync(path);
      const there = statSync(real, { bigint: true }), opened = fstatSync(fd, { bigint: true });
      if (there.dev !== opened.dev || there.ino !== opened.ino) return false;
    }
    return real.startsWith(realpathSync(root) + sep);
  } catch {
    return false;
  }
}

/** Reads a file a bot can write, as text. A bot may leave a pipe or a link in a file's place, and a synchronous read of
 * a pipe would hold the read open, and with it every other request the server has; a file something filled would be
 * read whole into memory. Neither is read, nor, with `root`, a file that turns out to be outside that folder. A missing
 * file throws as it does for any read. */
export function readRegularFile(path: string, maxBytes: number, root?: string): string {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || (root !== undefined && !openedWithin(fd, path, root))) throw new RegularFileError("not-a-file");
    if (info.size > maxBytes) throw new RegularFileError("too-large", info.size);
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}
