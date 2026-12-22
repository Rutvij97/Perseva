// Copyright (c) 2026 the Perseva authors.
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";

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

/** Reads a file a bot can write, as text. A bot may leave a pipe or a link in a file's place, and a synchronous read of
 * a pipe would hold the read open, and with it every other request the server has; a file something filled would be
 * read whole into memory. Neither is read. A missing file throws as it does for any read. */
export function readRegularFile(path: string, maxBytes: number): string {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) throw new RegularFileError("not-a-file");
    if (info.size > maxBytes) throw new RegularFileError("too-large", info.size);
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}
