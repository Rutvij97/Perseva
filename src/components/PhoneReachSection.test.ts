import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./ServerPairingCard", () => ({ ServerPairingCard: () => createElement("div", { "data-pairing-card": "" }) }));
import { reachable, tailscaleProblemKey, type ReachState } from "@/lib/reach";
import { PhoneReachSection, PhoneReachWays } from "./PhoneReachSection";

const OFF: ReachState = { wifi: { on: false, url: null, problem: null }, tailscale: { on: false, name: null, origin: null, https: false, problem: null }, blocked: null };
const draw = (state: ReachState, more: { busy?: boolean; error?: string | null } = {}) =>
  renderToStaticMarkup(createElement(PhoneReachWays, { state, busy: more.busy ?? false, error: more.error ?? null, simple: true, onWifi() {}, onTailscale() {}, onCheckTailscale() {} }));
const buttons = (html: string) => [...html.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)</g)].map((match) => `${match[2]}:${match[1]}`);

describe("Settings → Connect phone on the desktop app", () => {
  it("starts with both ways off and no pairing code to hand out", () => {
    const html = draw(OFF);
    expect(buttons(html)).toEqual(["Turn on:false", "Turn on:false"]);
    expect(html).toContain("Turn on Same Wi-Fi or Tailscale to make a pairing code.");
    expect(html).not.toContain("data-pairing-card");
    expect(html).not.toContain("data-reach-line");
  });

  it("shows where the server answers on Wi-Fi and offers the server's own pairing code", () => {
    const html = draw({ ...OFF, wifi: { on: true, url: "http://192.168.1.20:8799", problem: null } });
    expect(buttons(html)).toEqual(["Turn off:true", "Turn on:false"]);
    expect(html).toContain("Ready at http://192.168.1.20:8799.");
    expect(html).toContain("data-pairing-card");
    expect(html).not.toContain("data-reach-needs-way");
  });

  it("says so while Wi-Fi is on and this computer is on no home or office network", () => {
    const html = draw({ ...OFF, wifi: { on: true, url: null, problem: "this computer has no address on a home or office network" } });
    expect(html).toContain("This computer has no address on a home or office network yet.");
    expect(html).not.toContain("data-pairing-card");
  });

  it("words Tailscale by what it found, with a second try only while the switch is on", () => {
    const refused = draw({ ...OFF, tailscaleProblem: "signed-out" });
    expect(refused).toContain("Open Tailscale and sign in, then try again.");
    expect(refused).not.toContain("Check again");
    const waiting = draw({ ...OFF, tailscale: { on: true, name: "mac.tail1234.ts.net", origin: null, https: false, problem: "not-running" } });
    expect(waiting).toContain("Tailscale isn&#x27;t running. Open it, then try again.");
    expect(waiting).toContain("Check again");
    const ready = draw({ ...OFF, tailscale: { on: true, name: "mac.tail1234.ts.net", origin: "https://mac.tail1234.ts.net", https: true, problem: null } });
    expect(ready).toContain("Ready at https://mac.tail1234.ts.net, with Tailscale&#x27;s HTTPS certificate.");
    expect(ready).toContain("data-pairing-card");
  });

  it("lets an organization's policy keep both shut but never stops a switch from going off", () => {
    const blocked = "Acme does not allow remote access to this computer.";
    const html = draw({ ...OFF, wifi: { on: true, url: null, problem: null }, blocked });
    expect(html).toContain(blocked);
    const disabled = [...html.matchAll(/<button[^>]*>/g)].map((match) => / disabled=""/.test(match[0]));
    expect(disabled).toEqual([false, true]);
  });

  it("shows a failed switch and holds the buttons while one is changing", () => {
    expect(draw(OFF, { error: "could not save" })).toContain('role="alert"');
    expect([...draw(OFF, { busy: true }).matchAll(/<button[^>]*>/g)].every((match) => / disabled=""/.test(match[0]))).toBe(true);
  });

  it("draws nothing off the desktop app's own page", () => {
    expect(renderToStaticMarkup(createElement(PhoneReachSection, {}))).toBe("");
  });
});

describe("reach words", () => {
  it("is reachable once either door answers", () => {
    expect(reachable(OFF)).toBe(false);
    expect(reachable({ ...OFF, wifi: { on: true, url: "http://10.0.0.4:8799", problem: null } })).toBe(true);
    expect(reachable({ ...OFF, tailscale: { ...OFF.tailscale, on: true, origin: "http://mac.tail1234.ts.net:8799" } })).toBe(true);
  });

  it("has words for every state Tailscale reports and a fallback for one it does not know", () => {
    expect(tailscaleProblemKey(OFF)).toBeNull();
    for (const [problem, key] of [["not-installed", "remote.tailscale.notInstalled"], ["no-cli", "remote.tailscale.noCli"], ["needs-permission", "remote.tailscale.needsPermission"], ["something-new", "devices.computers.waiting"]] as const) {
      expect(tailscaleProblemKey({ ...OFF, tailscaleProblem: problem })).toBe(key);
    }
    expect(tailscaleProblemKey({ ...OFF, tailscale: { ...OFF.tailscale, on: true } })).toBe("devices.computers.waiting");
  });
});
