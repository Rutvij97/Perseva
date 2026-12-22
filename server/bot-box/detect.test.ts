import { describe, expect, it } from "vitest";

import { boxWanted, bwrapStart, cloudRole, detectBox, handsOnCapabilities } from "./detect.ts";

const tools = (found: Record<string, string>) => (name: string) => found[name] ?? null;

describe("deciding whether turns are boxed", () => {
  it("is on by default on a Cloud home, off everywhere else, and OMB_BOT_BOX decides either way", () => {
    expect(boxWanted({})).toBe("default");
    expect(boxWanted({ OMB_BOT_BOX: "0" })).toBe("off");
    expect(boxWanted({ OMB_BOT_BOX: "off" })).toBe("off");
    expect(boxWanted({ OMB_BOT_BOX: "1" })).toBe("on");
    expect(boxWanted({ OMB_BOT_BOX: "bwrap" })).toBe("on");
    expect(cloudRole({ OMB_CLOUD_ROLE: "home" })).toBe(true);
    expect(cloudRole({ OMB_CLOUD_ROLE: "team" })).toBe(true);
    expect(cloudRole({})).toBe(false);
    const working = { platform: "linux" as const, probe: () => true, which: tools({ bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" }) };
    expect(detectBox({ env: {}, ...working })).toEqual({ box: "off", reason: "not-cloud", tools: null });
    expect(detectBox({ env: { OMB_CLOUD_ROLE: "home" }, ...working })).toEqual({ box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" } });
    expect(detectBox({ env: { OMB_CLOUD_ROLE: "home", OMB_BOT_BOX: "0" }, ...working })).toEqual({ box: "off", reason: "switched-off", tools: null });
    expect(detectBox({ env: { OMB_BOT_BOX: "1" }, ...working }).box).toBe("bwrap");
  });

  it("never runs unboxed turns by surprise: no bwrap, a refusing kernel or another platform report off with the reason", () => {
    const env = { OMB_CLOUD_ROLE: "home" };
    expect(detectBox({ env, platform: "darwin", probe: () => true, which: tools({ bwrap: "/x" }) })).toEqual({ box: "off", reason: "not-linux", tools: null });
    expect(detectBox({ env, platform: "linux", probe: () => true, which: tools({}) })).toEqual({ box: "off", reason: "no-bwrap", tools: null });
    expect(detectBox({ env, platform: "linux", probe: () => false, which: tools({ bwrap: "/usr/bin/bwrap" }) })).toEqual({ box: "off", reason: "userns-refused", tools: null });
    expect(detectBox({ env, platform: "linux", probe: () => true, which: tools({ bwrap: "/usr/bin/bwrap" }) }).tools).toEqual({ bwrap: "/usr/bin/bwrap", socat: null });
  });
});

describe("starting bubblewrap from a server that holds a capability", () => {
  const status = (ambient: string) => () => `Name:\tnode\nCapInh:\t${ambient}\nCapPrm:\t${ambient}\nCapEff:\t${ambient}\nCapBnd:\t000001ffffffffff\nCapAmb:\t${ambient}\nSeccomp:\t0\n`;

  it("knows whether this process hands a capability on, and takes an unreadable status for no", () => {
    expect(handsOnCapabilities(status("0000000000000400"))).toBe(true);
    expect(handsOnCapabilities(status("0000000000000000"))).toBe(false);
    expect(handsOnCapabilities(() => "Name:\tnode\n")).toBe(false);
    expect(handsOnCapabilities(() => { throw new Error("no /proc"); })).toBe(false);
  });

  it("starts it directly where nothing is handed on", () => {
    expect(bwrapStart("/usr/bin/bwrap", false, "/usr/bin/setpriv")).toEqual(["/usr/bin/bwrap"]);
  });

  it("drops every handed-on capability first where one is, because bubblewrap refuses to start with any", () => {
    expect(bwrapStart("/usr/bin/bwrap", true, "/usr/bin/setpriv")).toEqual(["/usr/bin/setpriv", "--ambient-caps=-all", "--inh-caps=-all", "--", "/usr/bin/bwrap"]);
  });

  it("has no way to drop them without setpriv, and then starts it as it is: the probe reports the box off", () => {
    expect(bwrapStart("/usr/bin/bwrap", true, null)).toEqual(["/usr/bin/bwrap"]);
  });
});
