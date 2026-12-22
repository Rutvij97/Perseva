// Copyright (c) 2026 the Perseva authors.
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { writeContained } from "./contained-write.ts";

function folders() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "contained-write-")));
  const mine = join(base, "mine"), theirs = join(base, "theirs");
  mkdirSync(mine);
  mkdirSync(theirs);
  writeFileSync(join(theirs, "MEMORY.md"), "their notes");
  return { mine, theirs };
}

describe("a file the server writes into a bot's folder", () => {
  it("is written, and written over, where it was asked for", () => {
    const { mine } = folders();
    expect(writeContained(mine, "meetings", "a.md", "first, and longer")).toBe(join(mine, "meetings", "a.md"));
    writeContained(mine, "meetings", "a.md", "second");
    expect(readFileSync(join(mine, "meetings", "a.md"), "utf8")).toBe("second");
  });

  it("is not written through a link the bot left where the file goes", () => {
    const { mine, theirs } = folders();
    mkdirSync(join(mine, "meetings"));
    symlinkSync(join(theirs, "MEMORY.md"), join(mine, "meetings", "a.md"));
    expect(() => writeContained(mine, "meetings", "a.md", "overwritten")).toThrow("a link stands");
    expect(readFileSync(join(theirs, "MEMORY.md"), "utf8")).toBe("their notes");
  });

  it("is not written through a folder that is a link, or a second name for another file", () => {
    const { mine, theirs } = folders();
    symlinkSync(theirs, join(mine, "meetings"));
    expect(() => writeContained(mine, "meetings", "MEMORY.md", "overwritten")).toThrow("a link stands");
    mkdirSync(join(mine, "notes"));
    linkSync(join(theirs, "MEMORY.md"), join(mine, "notes", "a.md"));
    expect(() => writeContained(mine, "notes", "a.md", "overwritten")).toThrow("a link stands");
    expect(readFileSync(join(theirs, "MEMORY.md"), "utf8")).toBe("their notes");
  });
});

describe("a file the server could not finish writing", () => {
  it("leaves the one before it, and no half-written file beside it", () => {
    const { mine } = folders();
    writeContained(mine, "meetings", "a.md", "the transcript so far");
    let calls = 0;
    // The disk takes a few bytes, then no more.
    const stingy = ((fd: number, buffer: Uint8Array, offset: number) => (calls++ === 0 ? writeSync(fd, buffer, offset, 3) : 0)) as typeof writeSync;
    expect(() => writeContained(mine, "meetings", "a.md", "a longer transcript that does not fit", stingy)).toThrow(/took no more of it/);
    expect(readFileSync(join(mine, "meetings", "a.md"), "utf8")).toBe("the transcript so far");
    expect(readdirSync(join(mine, "meetings"))).toEqual(["a.md"]);
  });

  it("is written whole when the disk takes it a piece at a time", () => {
    const { mine } = folders();
    const slow = ((fd: number, buffer: Uint8Array, offset: number, length: number) => writeSync(fd, buffer, offset, Math.min(length, 4))) as typeof writeSync;
    writeContained(mine, "meetings", "b.md", "written four bytes at a time", slow);
    expect(readFileSync(join(mine, "meetings", "b.md"), "utf8")).toBe("written four bytes at a time");
  });

  it("keeps the file before it when a write fails outright", () => {
    const { mine } = folders();
    writeContained(mine, "meetings", "c.md", "kept");
    const broken = (() => { throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" }); }) as typeof writeSync;
    expect(() => writeContained(mine, "meetings", "c.md", "lost", broken)).toThrow(/no space left/);
    expect(readFileSync(join(mine, "meetings", "c.md"), "utf8")).toBe("kept");
    expect(readdirSync(join(mine, "meetings"))).toEqual(["c.md"]);
  });
});
