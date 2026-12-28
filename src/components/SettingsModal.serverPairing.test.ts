import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettingsSection } from "@/state/store";
import { SettingsModal } from "./SettingsModal";

// These pin the card as always offered; the server decides who may act.
const fixture = vi.hoisted(() => ({ section: "companion" as AppSettingsSection, config: undefined as { cloudHome?: boolean } | undefined, phonePairing: 0 }));
// Pinned to Advanced: these cover the Advanced rail; Simple has its own suite.
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => true, setAdvancedMode: () => {} }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: {} }) }));

vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(),
  useStore: () => ({ state: { appSettingsSection: fixture.section, config: fixture.config, appSettingsPhonePairing: fixture.phonePairing }, dispatch: vi.fn() }),
}));
vi.mock("./CustomDomainSettings", () => ({ CustomDomainSettings: () => null }));
vi.mock("./PhoneReachSection", () => ({ PhoneReachSection: ({ focusRequest }: { focusRequest?: number }) => `PHONE_REACH_SECTION focus=${focusRequest ?? 0}` }));
vi.mock("./ServerPairingCard", () => ({ ServerPairingCard: ({ cloudHome, focusRequest }: { cloudHome?: boolean; focusRequest?: number }) => `SERVER_PAIRING_CARD_MARKER${cloudHome ? " cloud" : ""} focus=${focusRequest ?? 0}` }));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.section = "companion";
  fixture.config = undefined;
  fixture.phonePairing = 0;
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const render = () => renderToStaticMarkup(createElement(SettingsModal));

// The page tells this computer's own app by its reach bridge, read off the global the preload sets.
const thisComputer = () => { vi.stubGlobal("window", { psv: { reach: {} } }); vi.stubGlobal("psv", { reach: {} }); };

describe("Settings → Remote access: server pairing card visibility", () => {
  it("is offered on a hosted server reached from a browser (no window.psv)", () => {
    vi.stubGlobal("window", {});
    expect(render()).toContain("SERVER_PAIRING_CARD_MARKER");
  });

  it("is offered inside the desktop app when it owns the server being paired against", () => {
    vi.stubGlobal("window", { psv: {} });
    expect(render()).toContain("SERVER_PAIRING_CARD_MARKER");
  });

});

describe("Settings → Phone & devices opened by Connect your phone", () => {
  it("on this computer, reveals the phone flow, not the server's pairing code", () => {
    fixture.phonePairing = 3;
    thisComputer();
    const html = render();
    expect(html).toContain("PHONE_REACH_SECTION focus=3");
    expect(html).not.toContain("SERVER_PAIRING_CARD_MARKER");
  });
  it("on another server, in a browser, reveals that server's pairing code", () => {
    fixture.phonePairing = 1;
    vi.stubGlobal("window", {});
    const html = render();
    expect(html).toContain("SERVER_PAIRING_CARD_MARKER focus=1");
    expect(html).not.toContain("PHONE_REACH_SECTION");
  });

  it("a plain visit reveals nothing", () => {
    thisComputer();
    const html = render();
    expect(html).toContain("PHONE_REACH_SECTION focus=0");
    expect(html).not.toContain("SERVER_PAIRING_CARD_MARKER");
  });

  it("this computer's page is Phone & devices; a server's own page is This server", () => {
    thisComputer();
    expect(render()).toContain(">Phone &amp; devices<");
    vi.stubGlobal("window", {}); vi.stubGlobal("psv", undefined);
    expect(render()).toContain(">This server<");
  });
});
