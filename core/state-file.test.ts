// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { readState } from "./state-file.ts";
import { memoryFs } from "./testing/memory-ports.ts";

const accept = (data: unknown) => ((data as { version?: number })?.version === 1 ? (data as { version: number; n: number }) : undefined);

describe("reading a state file", () => {
  it("gives what a good file holds, and nothing for a file that is not there or is empty", () => {
    const fs = memoryFs();
    fs.files.set("/s.json", '{"version":1,"n":7}');
    fs.files.set("/empty.json", "  ");
    expect(readState(fs, "/s.json", accept)).toEqual({ version: 1, n: 7 });
    expect(readState(fs, "/none.json", accept)).toBeUndefined();
    expect(readState(fs, "/empty.json", accept)).toBeUndefined();
    expect([...fs.files.keys()].sort()).toEqual(["/empty.json", "/s.json"]);
  });

  it("keeps a copy of a file it cannot use, cut short or from a newer version, before anything can write over it", () => {
    const fs = memoryFs();
    fs.files.set("/cut.json", '{"version":1,"n"');
    fs.files.set("/newer.json", '{"version":2,"n":9}');
    expect(readState(fs, "/cut.json", accept)).toBeUndefined();
    expect(readState(fs, "/newer.json", accept)).toBeUndefined();
    expect(fs.files.get("/cut.json.unreadable")).toBe('{"version":1,"n"');
    expect(fs.files.get("/newer.json.unreadable")).toBe('{"version":2,"n":9}');
  });

  it("still answers when the copy cannot be written", () => {
    const fs = memoryFs();
    fs.files.set("/cut.json", "{");
    fs.failNextWrite();
    expect(readState(fs, "/cut.json", accept)).toBeUndefined();
  });
});
