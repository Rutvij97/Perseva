import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/app-links", async (original) => ({ ...await original<typeof import("@/lib/app-links")>(), IOS_APP_STORE_URL: "https://apps.example.test/ios", ANDROID_APK_URL: "https://apps.example.test/perseva.apk" }));

import {
  phoneMenuItems,
  placeMenuItems,
  planUsageSummary,
  profileInitials,
  profileMenuItems,
  resetsIn,
  simplePhoneItems,
  simpleUpdateTop,
  accountDot,
  accountLabel,
  toolMenuItems,
  type PlanUsageWindows,
  profileLabel,
  updateBusy,
  updateNoteworthy,
  updateLabel,
  updatePhase,
} from "./SidebarProfileMenu";
import { ANDROID_APK_URL, IOS_APP_STORE_URL, isForkedFromLink, linked, openExternalLink, platformLabel } from "@/lib/app-links";
import { profileForSession } from "@/lib/session";
import {
  connectPhoneEntry,
  phoneDestinations,
  type PhonePairingAccess,
  type PhonePairingTarget,
} from "@/lib/phone-pairing";
import { PHONE_APPS, PhoneAppDialog, type PhoneAppConnect } from "./PhoneAppDialog";
import type { UpdaterState } from "@/lib/updater";
import type { SidebarMenuItem } from "./SidebarPopoverMenu";
import { InitialsAvatar } from "./Avatar";

const state = (patch: Partial<UpdaterState>): UpdaterState => ({ status: "idle", ...patch }) as UpdaterState;

describe("profileInitials", () => {
  it("takes the first letter of the first two words", () => {
    expect(profileInitials({ name: "Milind Soni" })).toBe("MS");
    expect(profileInitials({ name: "Ada Byron Lovelace" })).toBe("AB");
  });

  it("falls back to the email, then to a placeholder", () => {
    expect(profileInitials({ email: "you@x.dev" })).toBe("Y");
    expect(profileInitials({})).toBe("?");
    expect(profileInitials(undefined)).toBe("?");
  });

  it("ignores whitespace-only names", () => {
    expect(profileInitials({ name: "   ", email: "you@x.dev" })).toBe("Y");
  });
});

describe("profileLabel", () => {
  it("prefers the name, then the email, then You", () => {
    expect(profileLabel({ name: "Omkar", email: "o@x.dev" })).toBe("Omkar");
    expect(profileLabel({ email: "o@x.dev" })).toBe("o@x.dev");
    expect(profileLabel(undefined)).toBe("You");
  });
});

describe("the sidebar profile for a signed-in visitor", () => {
  it("uses the fallback while the session identity is still loading", () => {
    const visible = profileForSession(
      { name: "Owner", email: "owner@example.test", avatarUrl: "/owner.png" },
      null,
    );
    expect(profileLabel(visible)).toBe("You");
    expect(profileInitials(visible)).toBe("?");
    expect(visible?.avatarUrl).toBeUndefined();
  });

  it("shows the verified email and initials without the configured owner's name or avatar", () => {
    const visible = profileForSession(
      { name: "Owner", email: "owner@example.test", avatarUrl: "/owner.png" },
      { kind: "session", id: "s", label: "Ada's iPad", email: "ada@example.test", scopes: ["client"], expiresAt: 1 },
    );
    expect(profileLabel(visible)).toBe("ada@example.test");
    expect(profileInitials(visible)).toBe("A");
    expect(visible?.avatarUrl).toBeUndefined();
  });
});

describe("updatePhase", () => {
  it("reports the bridge's own in-flight states", () => {
    expect(updatePhase(state({ status: "checking" }), false)).toBe("checking");
    expect(updatePhase(state({ status: "downloading" }), false)).toBe("downloading");
    expect(updatePhase(state({ status: "preparing" }), false)).toBe("preparing");
    expect(updatePhase(state({ status: "installing" }), false)).toBe("installing");
  });

  it("acknowledges a check that found nothing", () => {
    expect(updatePhase(null, true)).toBe("up-to-date");
    expect(updatePhase(null, false)).toBe("idle");
  });

  it("lets a real status outrank the acknowledgement", () => {
    expect(updatePhase(state({ status: "downloading" }), true)).toBe("downloading");
  });
});

describe("updateLabel", () => {
  it("names the version it is ready to install", () => {
    expect(updateLabel("downloaded", state({ status: "downloaded", version: "0.2.0" }))).toBe(
      "Restart to update to Perseva 0.2.0",
    );
  });

  it("shows progress only once there is a percentage", () => {
    expect(updateLabel("downloading", state({ status: "downloading" }))).toBe("Starting download…");
    expect(updateLabel("downloading", state({ status: "downloading", percent: 41.6 }))).toBe("Downloading… 42%");
  });

  it("distinguishes native preparation from restart readiness", () => {
    expect(updateLabel("preparing", state({ status: "preparing", percent: 100 }))).toBe("Preparing update…");
    expect(updateLabel("installing", state({ status: "installing", message: "Restart is taking longer than expected." })))
      .toBe("Restart is taking longer than expected.");
    expect(updateLabel("downloaded", state({ status: "downloaded", version: "0.2.0", installMode: "handoff" })))
      .toBe("Install Perseva 0.2.0");
    expect(updateLabel("installing", state({ status: "installing", installMode: "handoff" })))
      .toBe("Opening a terminal…");
  });

  it("carries the updater's own message when something failed", () => {
    expect(updateLabel("error", state({ status: "error", message: "Network unreachable" }))).toBe(
      "Network unreachable",
    );
    expect(updateLabel("error", state({ status: "error" }))).toBe("The update didn't finish. Try again.");
  });

  it("points a hand-off at the terminal that finishes it", () => {
    expect(updateLabel("handed-off", state({ status: "handed-off" }))).toBe(
      "Finish the update in your terminal",
    );
  });

  it("defaults to the invitation to check", () => {
    expect(updateLabel("idle", null)).toBe("Check for updates");
    expect(updateLabel("up-to-date", null)).toBe("You're up to date");
  });
});

describe("updateBusy", () => {
  it("blocks clicks while something is in flight", () => {
    expect(updateBusy("checking")).toBe(true);
    expect(updateBusy("downloading")).toBe(true);
    expect(updateBusy("preparing")).toBe(true);
    expect(updateBusy("installing")).toBe(true);
    expect(updateBusy("downloaded")).toBe(false);
    expect(updateBusy("idle")).toBe(false);
  });

  it("blocks the gap between the click and the bridge catching up", () => {
    expect(updateBusy("downloaded", true)).toBe(true);
    expect(updateBusy("error", true)).toBe(true);
  });
});

describe("platformLabel", () => {
  it("names the platforms we ship, and stays quiet otherwise", () => {
    expect(platformLabel("darwin")).toBe("macOS");
    expect(platformLabel("win32")).toBe("Windows");
    expect(platformLabel("linux")).toBe("Linux");
    expect(platformLabel("freebsd")).toBeNull();
    expect(platformLabel(undefined)).toBeNull();
  });
});

describe("updateNoteworthy", () => {
  it("puts a real update on the profile row", () => {
    expect(updateNoteworthy("downloading")).toBe(true);
    expect(updateNoteworthy("preparing")).toBe(true);
    expect(updateNoteworthy("downloaded")).toBe(true);
    expect(updateNoteworthy("installing")).toBe(true);
    expect(updateNoteworthy("error")).toBe(true);
    expect(updateNoteworthy("handed-off")).toBe(true);
  });

  it("leaves a quiet updater quiet", () => {
    expect(updateNoteworthy("idle")).toBe(false);
    expect(updateNoteworthy("checking")).toBe(false);
    expect(updateNoteworthy("up-to-date")).toBe(false);
  });

  it("shows the click that has not landed yet", () => {
    expect(updateNoteworthy("idle", true)).toBe(true);
  });
});

describe("outward links", () => {
  it("has no release, plan or help page to send anyone to, in this edition", async () => {
    const real = await vi.importActual<typeof import("@/lib/app-links")>("@/lib/app-links");
    for (const url of [real.RELEASES_URL, real.APPROVAL_LEVELS_URL, real.PASSKEY_HELP_URL]) expect(linked(url)).toBe(false);
  });

  it("opens no address of the project this app was forked from, whatever asks", async () => {
    const opened = vi.fn();
    vi.stubGlobal("window", { ogb: { openExternal: opened }, open: opened });
    const fork = ["m", "aus", "bot"].join("");
    for (const url of [`https://www.open${fork}.com/pricing`, `https://docs.open${fork}.com/x`, `https://github.com/${["milind", "soni"].join("-")}/anything`, `https://discord.gg/${["9Wb8", "MEpXRs"].join("")}`, `https://apps.apple.com/in/app/${fork}/id1`, ""]) {
      expect(url === "" || isForkedFromLink(url), url).toBe(true);
      await openExternalLink(url);
    }
    expect(opened).not.toHaveBeenCalled();
    expect(isForkedFromLink("https://github.com/someone/else")).toBe(false);
    await openExternalLink("https://example.com/");
    expect(opened).toHaveBeenCalledWith("https://example.com/");
    vi.unstubAllGlobals();
  });
});

describe("the phone entries", () => {
  const admin: PhonePairingAccess = { session: { kind: "session", id: "s", label: "Mac", scopes: ["admin", "client"], expiresAt: 1 }, pairingCodes: true };
  const chatOnly: PhonePairingAccess = { session: { kind: "session", id: "s", label: "Phone", scopes: ["client"], expiresAt: 1 }, pairingCodes: true };
  const items = (target: PhonePairingTarget, access: PhonePairingAccess | null, connected = false) => {
    const onConnect = vi.fn(), onGetApp = vi.fn();
    const destinations = phoneDestinations(connectPhoneEntry(target, access));
    return { list: phoneMenuItems({ destinations, connected, onConnect, onGetApp }), onConnect, onGetApp };
  };
  const shown = (...args: Parameters<typeof items>) => items(...args).list.map((item) => [item.label, item.subtitle ?? null, ...(item.note ? [item.note] : [])]);
  const APP = ["Get the phone app", null];

  it("on this computer: Connect your phone, to this computer, then Get the phone app", () => {
    expect(shown("computer", null)).toEqual([["Connect your phone", "to this computer"], APP]);
  });

  it("on another server: to this server, and gone for a session that cannot make a pairing code", () => {
    expect(shown("server", admin)).toEqual([["Connect your phone", "to the bots here"], APP]);
    expect(shown("server", chatOnly)).toEqual([APP]);
    expect(shown("server", { ...admin, pairingCodes: false })).toEqual([APP]);
  });

  it("never offers the iOS-only entry it replaced", () => {
    for (const target of ["computer", "server"] as const) {
      expect(items(target, null).list.map((item) => item.label)).not.toContain("Get Perseva for iOS");
    }
  });

  it("each line hands on its own destination", () => {
    const { list, onConnect, onGetApp } = items("computer", null);
    list[0]!.onSelect();
    expect(onConnect).toHaveBeenLastCalledWith(expect.objectContaining({ id: "here", target: "computer" }));
    expect(onGetApp).not.toHaveBeenCalled();
    list[1]!.onSelect();
    expect(onGetApp).toHaveBeenCalledOnce();
  });

  it("shows this computer's live phone on this computer's line only", () => {
    expect(items("computer", null, true).list[0]!.trailing).toBeTruthy();
    expect(items("computer", null, false).list[0]!.trailing).toBeUndefined();
    expect(items("server", admin, true).list[0]!.trailing).toBeUndefined();
  });
});

describe("Get the phone app", () => {
  it("offers iPhone and Android wherever this edition has a store page for each", () => {
    expect(PHONE_APPS.map((app) => [app.id, app.url])).toEqual([["ios", IOS_APP_STORE_URL], ["android", ANDROID_APK_URL]]);
    expect(IOS_APP_STORE_URL).toBe("https://apps.example.test/ios");
  });

  it("has no store page of its own yet, so the real links are empty and the phone app is not offered", async () => {
    const real = await vi.importActual<typeof import("@/lib/app-links")>("@/lib/app-links");
    expect([real.IOS_APP_STORE_URL, real.ANDROID_APK_URL, real.RELEASES_URL, real.ORGANIZATION_PORTAL_ORIGIN]).toEqual(Array(4).fill(""));
  });

  const render = (connect?: PhoneAppConnect[]) => {
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
    try {
      return renderToStaticMarkup(createElement(PhoneAppDialog, { open: true, onClose: () => {}, connect }));
    } finally {
      vi.unstubAllGlobals();
    }
  };
  const to = (key: string, subtitle: string): PhoneAppConnect => ({ key, subtitle, onSelect: () => {} });

  it("draws a code to scan for each, and points on to Connect your phone where this window can pair", () => {
    const html = render([to("here", "to this computer")]);
    expect(html).toContain('data-phone-app="ios"');
    expect(html).toContain('data-phone-app="android"');
    expect(html.match(/<svg/g)?.length).toBe(2);
    expect(html).toContain("Open in the App Store");
    expect(html).toContain("Download the APK");
    expect(html).toContain("Connect your phone");
    expect(html).toContain("to this computer");
    expect(render()).not.toContain("Connect your phone");
    expect(render([])).not.toContain("Connect your phone");
  });

  it("offers every destination the menu does, in the same order", () => {
    const html = render([to("cloud", "to the Cloud (always on)"), to("here", "to this computer")]);
    expect(html.indexOf('data-phone-app-connect="cloud"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-phone-app-connect="cloud"')).toBeLessThan(html.indexOf('data-phone-app-connect="here"'));
  });

  it("is not drawn while closed", () => {
    expect(renderToStaticMarkup(createElement(PhoneAppDialog, { open: false, onClose: () => {} }))).toBe("");
  });
});

describe("profileMenuItems", () => {
  const noop = () => {};
  const build = (patch: Partial<Parameters<typeof profileMenuItems>[0]> = {}) => profileMenuItems({
    phone: [{ key: "phone-app", label: "Get the phone app", onSelect: noop }],
    usage: true,
    update: null,
    onUsage: noop, onSettings: noop, onShortcuts: noop, onAbout: noop,
    ...patch,
  });

  it("groups usage and the phone, then help and settings", () => {
    const items = build();
    expect(items.map((item) => item.key)).toEqual(["usage", "phone-app", "support", "settings"]);
    expect(items.some((item) => item.separatorBefore)).toBe(false);
    expect(items.find((item) => item.key === "support")!.submenu!.map((item) => item.key)).toEqual(["shortcuts", "about"]);
  });

  it("only offers what this window has: no usage on a remote server", () => {
    expect(build({ usage: false }).map((item) => item.key)).toEqual(["phone-app", "support", "settings"]);
  });

  it("keeps the update entry beside settings", () => {
    const update = { key: "update", label: "Check for updates", onSelect: noop };
    expect(build({ update }).map((item) => item.key)).toEqual(["usage", "phone-app", "support", "settings", "update"]);
  });

  it("offers Apps beside Usage, in both menus, and opens the page where an app is connected", () => {
    const onApps = vi.fn();
    const items = build({ onApps });
    expect(items.map((item) => item.key)).toEqual(["usage", "apps", "phone-app", "support", "settings"]);
    items.find((item) => item.key === "apps")!.onSelect();
    expect(onApps).toHaveBeenCalledOnce();
    const simple = profileMenuItems({ phone: [], usage: true, update: null, simple: { tools: [], places: [] }, onUsage: noop, onApps, onSettings: noop, onShortcuts: noop, onAbout: noop });
    expect(simple.map((item) => item.key)).toEqual(["usage", "apps", "settings", "support"]);
  });

  it("opens the Usage page of Settings", () => {
    const onUsage = vi.fn();
    build({ onUsage }).find((item) => item.key === "usage")!.onSelect();
    expect(onUsage).toHaveBeenCalledOnce();
  });
});

describe("Simple mode's account menu", () => {
  const noop = () => {};
  const tools = toolMenuItems({ archived: { count: 2, open: noop } });
  const place = (patch: Partial<Parameters<typeof placeMenuItems>[0]> = {}) => ({
    bridge: { state: async () => ({ local: true, name: "This computer" }), menu: async () => {} },
    current: { local: true, name: "This computer" },
    cloudHome: false,
    onLine: "",
    openMenu: vi.fn(),
    switchable: true,
    ...patch,
  });
  const build = (patch: Partial<Parameters<typeof profileMenuItems>[0]> = {}) => profileMenuItems({
    phone: simplePhoneItems({ connected: false, onGetApp: noop }),
    usage: true,
    update: { key: "update", label: "Check for updates", onSelect: noop },
    simple: { tools, places: placeMenuItems(place()) },
    onUsage: noop, onSettings: noop, onShortcuts: noop, onAbout: noop,
    ...patch,
  });
  const groups = (items: SidebarMenuItem[]) => items.reduce<string[][]>((all, item) => {
    if (item.separatorBefore || all.length === 0) all.push([]);
    all[all.length - 1]!.push(item.key);
    return all;
  }, []);

  it("leads with the archive while it holds something, then usage and Settings, then the phone app and support, then where this window is", () => {
    const items = build();
    expect(groups(items)).toEqual([
      ["archived"],
      ["usage", "settings"],
      ["phone-app", "support"],
      ["place", "switch-place"],
    ]);
    expect(items.find((item) => item.key === "support")!.submenu!.map((item) => item.key)).toEqual(["shortcuts", "about", "update"]);
  });

  it("raises an update that is ready or failed to its own top row with a pill, and keeps it out of support", () => {
    const update = { key: "update", label: "Restart to update to Perseva 0.2.0", subtitle: "notes", attention: true, onSelect: noop };
    const items = build({ update, updateTop: { label: "Update ready", action: "Restart" } });
    expect(groups(items)[0]).toEqual(["update"]);
    expect(items[0]).toMatchObject({ label: "Update ready", subtitle: undefined, attention: false });
    expect(renderToStaticMarkup(createElement("div", null, items[0]!.trailing))).toContain(">Restart</span>");
    expect(items[1]!.separatorBefore).toBe(true);
    expect(items.find((item) => item.key === "support")!.submenu!.map((item) => item.key)).not.toContain("update");
  });

  it("raises a downloaded or failed app update and a newer server, and nothing else", () => {
    expect(simpleUpdateTop({ source: "desktop", phase: "downloaded" })).toEqual({ label: "Update ready", action: "Restart" });
    expect(simpleUpdateTop({ source: "desktop", phase: "downloaded", installMode: "handoff" })).toEqual({ label: "Update ready", action: "Install" });
    expect(simpleUpdateTop({ source: "desktop", phase: "error" })).toEqual({ label: "Update failed", action: "Retry" });
    expect(simpleUpdateTop({ source: "server", phase: "available" })).toEqual({ label: "Update ready", action: "Install" });
    expect(simpleUpdateTop({ source: "server", phase: "reload" })).toEqual({ label: "Update ready", action: "Restart" });
    for (const phase of ["idle", "checking", "downloading", "up-to-date"] as const) expect(simpleUpdateTop({ source: "desktop", phase })).toBeNull();
    expect(simpleUpdateTop({ source: "server", phase: "error" })).toBeNull();
    expect(simpleUpdateTop(null)).toBeNull();
  });

  it("gives the usage row a trailing meta and a chevron, with the reset as its second line", () => {
    const usageRow = (items: SidebarMenuItem[]) => items.find((item) => item.key === "usage")!;
    expect(usageRow(build({ usageSummary: { value: "12% used", weekly: true, resets: "Resets in 3 days" } })))
      .toMatchObject({ label: "Weekly usage", value: "12% used", subtitle: "Resets in 3 days", chevron: true });
    expect(usageRow(build())).toMatchObject({ label: "Usage", chevron: true });
    expect(usageRow(build()).value).toBeUndefined();
  });

  it("keeps Advanced's account menu as it was", () => {
    const items = build({ simple: undefined, usageSummary: { value: "12% used" } });
    expect(items.map((item) => item.key)).toEqual(["usage", "phone-app", "support", "settings", "update"]);
    expect(items[0]!.chevron).toBeUndefined();
  });

  it("lists Archived bots while there are any, and nothing that is a place in the sidebar", () => {
    const open = vi.fn();
    const items = toolMenuItems({ archived: { count: 3, open } });
    expect(items.map((item) => [item.key, item.value])).toEqual([["archived", "3"]]);
    items[0]!.onSelect();
    expect(open).toHaveBeenCalledOnce();
    expect(toolMenuItems({ archived: { count: 0, open } })).toEqual([]);
    expect(toolMenuItems({})).toEqual([]);
  });

  it("names the account button after the person and whatever its dot is raised for", () => {
    expect(accountLabel("You", { update: null })).toBe("You");
    expect(accountLabel("Ada", { update: "Update failed. Try again." })).toBe("Ada · Update failed. Try again.");
  });

  it("raises the avatar's dot red for a failed update, the accent for an update", () => {
    expect(accountDot({ update: null })).toBeNull();
    expect(accountDot({ update: "failed" })).toBe("danger");
    expect(accountDot({ update: "news" })).toBe("accent");
  });

  it("draws a person instead of a question mark for someone with no name, at the trigger's own size", () => {
    const glyph = createElement("svg", { "data-glyph": "" });
    const nameless = renderToStaticMarkup(createElement(InitialsAvatar, { initials: profileInitials({}), size: 36, fallback: glyph, fontSize: 14 }));
    expect(nameless).toContain("data-glyph");
    expect(nameless).not.toContain("?");
    expect(nameless).toContain("font-size:14px");
    expect(renderToStaticMarkup(createElement(InitialsAvatar, { initials: "AL", size: 50 }))).toContain("font-size:19px");
  });

  it("does not repeat the sidebar's places: Calendar, Projects and Team are rows there", () => {
    expect(tools.map((item) => item.key)).toEqual(["archived"]);
  });

  it("ticks the current place and switches through the same native menu as the server pill", () => {
    const here = place();
    const items = placeMenuItems(here);
    expect(items.map((item) => [item.key, item.label])).toEqual([["place", "This computer"], ["switch-place", "Switch to…"]]);
    expect(items[0]!.trailing).toBeTruthy();
    items[0]!.onSelect();
    items[1]!.onSelect();
    expect(here.openMenu).toHaveBeenCalledTimes(2);
  });

  it("offers no place row where the window cannot switch", () => {
    expect(placeMenuItems(place({ bridge: undefined, switchable: false }))).toEqual([]);
  });

  it("shows one Get the phone app row, dotted while this computer's phone is connected", () => {
    expect(simplePhoneItems({ connected: true, onGetApp: noop }).map((item) => [item.key, Boolean(item.trailing)])).toEqual([["phone-app", true]]);
    expect(simplePhoneItems({ connected: false, onGetApp: noop })[0]!.trailing).toBeUndefined();
  });
});

describe("the usage meta", () => {
  const now = Date.parse("2026-10-27T12:00:00Z");
  const window = (usedPercent: number | null, resetsAt: string | null = null) => ({ available: usedPercent !== null, usedPercent, resetsAt });
  const provider = (patch: Partial<PlanUsageWindows["providers"][number]> = {}) => ({ ok: true, plan: null, weekly: window(null), fiveHour: window(null), ...patch });

  it("reads the tightest weekly window, then the 5-hour one, with when it resets", () => {
    const report = { providers: [provider({ weekly: window(12, "2026-10-30T12:00:00Z") }), provider({ weekly: window(31.6, "2026-10-28T12:00:00Z") }), provider({ ok: false, weekly: window(90) })] };
    expect(planUsageSummary(report, now)).toEqual({ value: "32% used", weekly: true, resets: "Resets tomorrow" });
    expect(planUsageSummary({ providers: [provider({ fiveHour: window(40, "2026-10-27T15:00:00Z") })] }, now)).toEqual({ value: "40% used", weekly: false, resets: "Resets in 3 hours" });
  });

  it("falls back to a plan's monthly budget when it has no rolling window", () => {
    const report = { providers: [provider({ extra: [{ label: "Monthly spend", usedPercent: 9.3 }, { label: "Other", usedPercent: 80 }] })] };
    expect(planUsageSummary(report, now)).toEqual({ value: "9% used" });
    expect(planUsageSummary({ providers: [provider({ extra: [{ label: "Other", usedPercent: 80 }] })] }, now)).toBeNull();
  });

  it("shows nothing without a percent, not even the plan's name", () => {
    expect(planUsageSummary({ providers: [provider({ plan: "Max" })] }, now)).toBeNull();
    expect(planUsageSummary({ providers: [provider()] }, now)).toBeNull();
    expect(planUsageSummary(null, now)).toBeNull();
  });

  it("says when a reset is days away, and nothing once it has passed", () => {
    expect(resetsIn(now + 3 * 86_400_000, now)).toBe("Resets in 3 days");
    expect(resetsIn(now - 1, now)).toBeUndefined();
    expect(resetsIn(null, now)).toBeUndefined();
  });
});
