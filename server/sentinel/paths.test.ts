import { describe, expect, it } from "vitest";

import { defaultSentinelOut, isInside } from "./paths.ts";

describe("sentinel paths", () => {
  it("keeps Sentinel's files in the platform's state folder, outside the data dir", () => {
    expect(defaultSentinelOut("/Users/perseva/.perseva", "darwin", "/Users/perseva", {})).toBe("/Users/perseva/Library/Application Support/perseva-sentinel");
    expect(defaultSentinelOut("/home/perseva/.perseva", "linux", "/home/perseva", {})).toBe("/home/perseva/.local/state/perseva-sentinel");
    expect(defaultSentinelOut("/home/perseva/.perseva", "linux", "/home/perseva", { XDG_STATE_HOME: "/var/state/perseva" })).toBe("/var/state/perseva/perseva-sentinel");
    // a relative XDG_STATE_HOME is invalid by the spec and ignored
    expect(defaultSentinelOut("/home/perseva/.perseva", "linux", "/home/perseva", { XDG_STATE_HOME: "state" })).toBe("/home/perseva/.local/state/perseva-sentinel");
    expect(defaultSentinelOut("C:\\Users\\perseva\\.perseva", "win32", "C:\\Users\\perseva", { LOCALAPPDATA: "D:\\Local" })).toBe("D:\\Local\\perseva-sentinel");
  });

  it("gives any other data dir its own subfolder, the same one every time", () => {
    const other = defaultSentinelOut("/srv/omb-data", "linux", "/home/perseva", {});
    expect(other).toMatch(/^\/home\/perseva\/\.local\/state\/perseva-sentinel\/data-[0-9a-f]{12}$/);
    expect(defaultSentinelOut("/srv/omb-data", "linux", "/home/perseva", {})).toBe(other);
    expect(defaultSentinelOut("/srv/omb-data-2", "linux", "/home/perseva", {})).not.toBe(other);
  });

  it("knows when a folder is inside another", () => {
    expect(isInside("/d/omb/sentinel", "/d/omb", "linux")).toBe(true);
    expect(isInside("/d/omb", "/d/omb", "linux")).toBe(true);
    expect(isInside("/d/omb-sentinel", "/d/omb", "linux")).toBe(false);
    expect(isInside("/d", "/d/omb", "linux")).toBe(false);
    expect(isInside("C:\\d\\omb\\x", "C:\\d\\omb", "win32")).toBe(true);
  });
});
