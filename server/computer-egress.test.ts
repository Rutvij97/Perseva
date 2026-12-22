import { afterEach, describe, expect, it, vi } from "vitest";
import { GUARD_IMAGE, GUARD_RULES, guardEgress, guardsPrivateNetwork } from "./computer-egress.ts";

afterEach(() => vi.restoreAllMocks());

const HELPER = `run --rm --network container:desk --cap-drop ALL --cap-add NET_ADMIN --user 0:0 ${GUARD_IMAGE}`;

function runtime(responses: Record<string, string | Error>, onBuild?: (context: string) => void) {
  const calls: string[] = [];
  return {
    calls,
    run: async (args: string[]) => {
      const key = args.join(" ");
      if (key.startsWith(`build --force-rm -t ${GUARD_IMAGE} `)) {
        calls.push("build");
        onBuild?.(args.at(-1)!);
        return { stdout: "" };
      }
      calls.push(key);
      const response = responses[key];
      if (response === undefined || response instanceof Error) throw response ?? new Error(`unexpected ${key}`);
      return { stdout: response };
    },
  };
}

describe("keeping a bot's desktop off private addresses", () => {
  it("is on for a Linux server, off in the desktop app and off Linux, and can be forced either way", () => {
    expect(guardsPrivateNetwork({}, "linux")).toBe(true);
    expect(guardsPrivateNetwork({ OMB_DESKTOP_PARENT: "1" }, "linux")).toBe(false);
    expect(guardsPrivateNetwork({}, "darwin")).toBe(false);
    expect(guardsPrivateNetwork({}, "win32")).toBe(false);
    expect(guardsPrivateNetwork({ OMB_LOCAL_VM_PRIVATE_NETWORK: "block" }, "darwin")).toBe(true);
    expect(guardsPrivateNetwork({ OMB_LOCAL_VM_PRIVATE_NETWORK: "allow" }, "linux")).toBe(false);
  });

  it("refuses every private range and the metadata range, and leaves loopback, replies and name lookups open", () => {
    for (const range of ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "100.64.0.0/10", "fc00::/7"]) {
      expect(GUARD_RULES).toContain(range);
    }
    const lines = GUARD_RULES.split("\n").map((line) => line.trim());
    const refuse = lines.findIndex((line) => line.startsWith("ip daddr"));
    for (const open of ['oifname "lo" accept', "ct state established,related accept", "meta l4proto { tcp, udp } th dport 53 accept"]) {
      expect(lines.indexOf(open)).toBeGreaterThan(-1);
      expect(lines.indexOf(open)).toBeLessThan(refuse);
    }
    // Everything else stays allowed: the public internet is the point of the desktop.
    expect(GUARD_RULES).toContain("policy accept");
    // Loading twice must not stack a second copy.
    expect(lines.slice(0, 2)).toEqual(["table inet perseva_guard", "delete table inet perseva_guard"]);
  });

  it("loads the rules from a helper that shares the desktop's network and alone holds the privilege", async () => {
    const fake = runtime({ [`image inspect ${GUARD_IMAGE}`]: "[]", [HELPER]: "" });

    expect(await guardEgress(fake.run, "desk")).toBe(true);

    expect(fake.calls).toEqual([`image inspect ${GUARD_IMAGE}`, HELPER]);
  });

  it("builds the helper once when the host does not have it, with the rules inside", async () => {
    const { readFileSync } = await import("node:fs");
    let dockerfile = "";
    const fake = runtime({ [`image inspect ${GUARD_IMAGE}`]: new Error("no such image"), [HELPER]: "" }, (context) => {
      dockerfile = readFileSync(`${context}/Dockerfile`, "utf8");
    });

    expect(await guardEgress(fake.run, "desk")).toBe(true);

    expect(fake.calls).toEqual([`image inspect ${GUARD_IMAGE}`, "build", HELPER]);
    expect(dockerfile).toMatch(/^FROM docker\.io\/library\/alpine@sha256:[0-9a-f]{64}\n/);
    expect(dockerfile).toContain("apk add --no-cache nftables");
    expect(dockerfile).toContain("'    ip daddr { 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, 100.64.0.0/10 } reject'");
    expect(dockerfile).toContain('CMD ["nft", "-f", "/etc/perseva-guard.nft"]');
  });

  it("answers no and says so when the host cannot do it, and never throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fake = runtime({ [`image inspect ${GUARD_IMAGE}`]: "[]", [HELPER]: new Error("Could not process rule: Operation not supported") });

    expect(await guardEgress(fake.run, "desk")).toBe(false);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining("could not keep desk off private addresses"));
  });
});
