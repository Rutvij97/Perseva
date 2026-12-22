import { beforeEach, describe, expect, it, vi } from "vitest";

const inbox = vi.hoisted(() => ({ openInbox: vi.fn() }));
const projects = vi.hoisted(() => ({ focusWorkProject: vi.fn() }));
vi.mock("@/state/inbox", () => inbox);
vi.mock("@/lib/work-projects", () => projects);

import type { Bot } from "@/state/store";
import { goToMatches, type GoToContext } from "./go-to";

const bot = (id: string, name: string, extra: Partial<Bot> = {}) => ({ id, name, ...extra }) as Bot;
const dispatch = vi.fn();
const context = (over: Partial<GoToContext> = {}): GoToContext => ({
  bots: [bot("scout", "Scout"), bot("ledger", "Ledger"), bot("nova", "Nova"), bot("atlas", "Atlas"), bot("ghost", "Ghost", { hidden: true })],
  selectedId: "ledger", advanced: true, inbox: true, projects: true, remote: false, desktop: { workspaces: false, organization: false }, dispatch, ...over,
});
const labels = (query: string, over: Partial<GoToContext> = {}) => goToMatches(query, context(over)).map((item) => item.label);
const pick = (query: string, id: string, over: Partial<GoToContext> = {}) => goToMatches(query, context(over)).find((item) => item.id === id)!.go();

beforeEach(() => { dispatch.mockReset(); inbox.openInbox.mockReset(); projects.focusWorkProject.mockReset(); });

describe("search that finds features", () => {
  it("offers nothing for one letter or none", () => {
    expect(labels("")).toEqual([]);
    expect(labels(" c ")).toEqual([]);
  });

  it("finds the app's places by name, whatever the capitals", () => {
    expect(labels("calen")[0]).toBe("Calendar");
    expect(labels("INBOX")[0]).toBe("Inbox");
    expect(labels("proj")[0]).toBe("Projects");
    expect(labels("team")[0]).toBe("Team");
    expect(labels("apps")[0]).toBe("Apps");
  });

  it("finds a place by the words people use for it", () => {
    expect(labels("routines")).toContain("Calendar");
    expect(labels("webhook")).toContain("Calendar");
    expect(labels("gmail")).toContain("Apps");
    expect(labels("departments")).toContain("Team");
  });

  it("puts a name that starts with the words ahead of one that only mentions them", () => {
    const found = labels("app");
    expect(found.indexOf("Apps")).toBe(0);
    expect(found.indexOf("Settings › Appearance")).toBeGreaterThan(0);
  });

  it("opens each place the way its own button does", () => {
    pick("calendar", "place:calendar");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "showRoutines", view: "calendar" });
    pick("team", "place:team");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "showTeamMap" });
    pick("apps", "place:apps");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: true });
    pick("inbox", "place:inbox");
    expect(inbox.openInbox).toHaveBeenCalledTimes(1);
    pick("projects", "place:projects");
    expect(projects.focusWorkProject, "the list of projects, not the one last opened").toHaveBeenLastCalledWith(null);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "showProjects" });
    pick("shortcuts", "place:shortcuts");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "toggleShortcuts", open: true });
  });

  it("leaves out the places this session has no page for", () => {
    expect(labels("inbox", { inbox: false })).not.toContain("Inbox");
    expect(labels("projects", { projects: false })).not.toContain("Projects");
  });

  it("finds a settings page by name or by a word for it, and opens that page", () => {
    expect(labels("dark mode")).toEqual(["Settings › Appearance"]);
    expect(labels("appearance")[0]).toBe("Settings › Appearance");
    pick("dark mode", "settings:appearance");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "appearance" });
  });

  it("leaves a settings page to Settings' own search where who may see it is decided there", () => {
    for (const query of ["people", "clients", "harness", "activity"]) for (const label of labels(query)) expect(label).not.toMatch(/^Settings › (People|Clients|Harness|Activity)/);
  });

  it("keeps Simple mode to the settings pages it shows", () => {
    expect(labels("backups", { advanced: true })).toContain("Settings › Backups");
    expect(labels("backups", { advanced: false })).not.toContain("Settings › Backups");
  });

  it("offers only the pages a window onto another computer's app has", () => {
    const found = labels("appearance", { remote: true });
    expect(found).toContain("Settings › Appearance");
    expect(labels("usage", { remote: true }).filter((label) => label.startsWith("Settings ›"))).toEqual([]);
  });

  it("offers a bot's page for the open bot first, then two more, and never a hidden bot", () => {
    const found = goToMatches("memory", context());
    const pages = found.filter((item) => item.id.startsWith("bot:"));
    expect(pages.map((item) => item.label)).toEqual(["Ledger › Memory", "Scout › Memory", "Nova › Memory"]);
    expect(pages.every((item) => item.hint === "Bot page")).toBe(true);
    expect(pages[0]!.bot?.id).toBe("ledger");
  });

  it("puts a bot's page named by the words ahead of a settings page that only mentions them", () => {
    const found = labels("memory");
    expect(found[0]).toBe("Ledger › Memory");
    expect(found.filter((label) => label.startsWith("Settings ›")).every((label) => found.indexOf(label) > 2)).toBe(true);
  });

  it("takes a bot named in the words", () => {
    const pages = goToMatches("scout soul", context()).filter((item) => item.id.startsWith("bot:"));
    expect(pages.map((item) => item.label)).toEqual(["Scout › Soul"]);
    pages[0]!.go();
    expect(dispatch).toHaveBeenLastCalledWith({ type: "toggleSettings", open: true, section: "soul", botId: "scout" });
  });

  it("offers no bot page for a bot's name alone", () => {
    expect(goToMatches("scout", context()).filter((item) => item.id.startsWith("bot:"))).toEqual([]);
  });

  it("never shows more than five places and pages, and three bot pages", () => {
    const found = goToMatches("se", context());
    expect(found.filter((item) => !item.id.startsWith("bot:")).length).toBeLessThanOrEqual(5);
    expect(found.filter((item) => item.id.startsWith("bot:")).length).toBeLessThanOrEqual(3);
  });

  it("offers a member no Usage page, which shows only the owner anything", () => {
    const usage = (over: Partial<GoToContext> = {}) => goToMatches("usage", context(over)).some((item) => item.id === "settings:usage");
    expect(usage()).toBe(true);
    expect(usage({ admin: false })).toBe(false);
  });

  it("offers only a bot page that opens as itself: none in Simple mode that would land on the bot's first tab, and never who can see it", () => {
    expect(labels("scout voice", { advanced: true }).length).toBeGreaterThan(0);
    expect(labels("scout voice", { advanced: false })).toEqual([]);
    expect(labels("scout memory", { advanced: false }).length).toBeGreaterThan(0);
    for (const advanced of [true, false]) expect(goToMatches("scout who can see", context({ advanced })).filter((item) => item.id.endsWith(":visibility"))).toEqual([]);
  });
});
