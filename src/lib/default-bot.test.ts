import { describe, expect, it } from "vitest";

import { chiefChoices, chiefFor, chiefStepFits, createChiefPatch, hiddenFromSidebar, INTRO_CHIPS, introChips, myDefaultBot, setupSteps, someoneElsesDefaultBot } from "./default-bot";
import { partitionSidebarBots } from "./sidebar-layout";
import type { DefaultBotFields } from "../../shared/default-bot";

const bot = (id: string, fields: DefaultBotFields = {}): DefaultBotFields & { id: string } => ({ id, ...fields });

describe("Perseva in the sidebar", () => {
  it("leaves out a Perseva whose Show switch is off, and on a Team Cloud other people's, but keeps the viewer's own", () => {
    const bots = [
      bot("perseva", { defaultBot: {} }),
      bot("ada-perseva", { defaultBot: { person: "ada@example.com" } }),
      bot("bea-perseva", { defaultBot: { person: "bea@example.com" } }),
      bot("writer"),
    ];
    const shown = (viewerEmail: string | null) => partitionSidebarBots(bots, { viewerEmail }).unsectionedBots.map((entry) => entry.id);
    expect(shown("ada@example.com")).toEqual(["perseva", "ada-perseva", "writer"]);
    expect(shown(null)).toEqual(["perseva", "writer"]);
    bots[0] = bot("perseva", { defaultBot: {}, sidebarHidden: true });
    expect(shown(null)).toEqual(["writer"]);
    expect(hiddenFromSidebar(bots[0]!, null)).toBe(true);
    expect(someoneElsesDefaultBot(bots[2]!, "ADA@example.com".toLowerCase())).toBe(true);
  });

  it("finds the viewer's own Perseva: their own on a team, the place's otherwise, none until the viewer is known", () => {
    const team = [bot("ada-perseva", { defaultBot: { person: "ada@example.com" } }), bot("writer")];
    expect(myDefaultBot(team, undefined)).toBeUndefined();
    expect(myDefaultBot(team, "ada@example.com")?.id).toBe("ada-perseva");
    expect(myDefaultBot(team, "bea@example.com")).toBeUndefined();
    const place = [bot("writer"), bot("perseva", { defaultBot: {} })];
    expect(myDefaultBot(place, null)?.id).toBe("perseva");
    expect(myDefaultBot(place, "owner@example.com")?.id).toBe("perseva");
  });
});

describe("Perseva's identity is its mark, never its name", () => {
  it("keeps finding a renamed Perseva for the Settings switch and the sidebar, and keeps it out of the list while its welcome is open", () => {
    const bots = [bot("writer"), { ...bot("perseva", { defaultBot: {} }), name: "Jarvis" }];
    expect(myDefaultBot(bots, null)?.id).toBe("perseva");
    expect(partitionSidebarBots(bots, { viewerEmail: null }).unsectionedBots.map((entry) => entry.id)).toEqual(["writer", "perseva"]);
    expect(partitionSidebarBots(bots, { viewerEmail: null, welcoming: "perseva" }).unsectionedBots.map((entry) => entry.id)).toEqual(["writer"]);
  });
});

describe("what Perseva offers to set up", () => {
  const fresh = { aiReady: false, ownBots: 0, team: false };

  it("in Advanced mode: an AI, bots, apps, and a phone where there is a phone app", () => {
    expect(setupSteps(fresh, true)).toEqual(["ai", "bots", "apps", "phone"]);
    expect(setupSteps({ ...fresh, aiReady: true }, true)).toEqual(["bots", "apps", "phone"]);
    expect(setupSteps({ ...fresh, ownBots: 3 })).toEqual(["ai"]);
    expect(setupSteps({ ...fresh, team: true })).toEqual([]);
  });

  it("lists the phone app as a set-up step, and offers it in the first chips, since this edition has one", () => {
    expect(setupSteps(fresh)).toEqual(["ai", "bots", "apps", "phone"]);
    expect(introChips(fresh)).toEqual(["ai", "apps", "phone"]);
    expect(introChips({ ...fresh, aiReady: true, appsConnected: true })).toEqual(["phone"]);
  });

  it("in Simple mode, chips for only what its look around found missing, in order: AI, apps, skills, phone", () => {
    expect(introChips(fresh, true)).toEqual(["ai", "apps", "phone"]);
    expect(introChips({ ...fresh, aiReady: true, importFound: true }, true)).toEqual(["apps", "import", "phone"]);
    expect(introChips({ ...fresh, aiReady: true, appsConnected: true, phonePaired: true }, true)).toEqual([]);
    expect(INTRO_CHIPS).toBe(3);
  });

  it("never offers a bot (the sidebar's + adds one), nor nags a person who is set up or a Team Cloud member", () => {
    expect(introChips(fresh)).not.toContain("bots");
    expect(introChips({ ...fresh, aiReady: true, ownBots: 3, importFound: true })).toEqual([]);
    expect(introChips({ ...fresh, ownBots: 3 })).toEqual(["ai"]);
    expect(introChips({ ...fresh, team: true })).toEqual([]);
  });
});

describe("the first run's Chief step", () => {
  const perseva = { id: "perseva", defaultBot: {}, chiefOfStaff: true };

  it("shows for a Perseva not yet introduced, where it is the Chief or there is none", () => {
    expect(chiefStepFits([perseva], perseva)).toBe(true);
    expect(chiefStepFits([{ ...perseva, chiefOfStaff: false }], { ...perseva, chiefOfStaff: false })).toBe(true);
  });

  it("is skipped where another bot is the Chief, once Perseva has met the person, and with no Perseva", () => {
    const other = { ...perseva, chiefOfStaff: false };
    expect(chiefStepFits([other, { id: "research", chiefOfStaff: true }], other)).toBe(false);
    expect(chiefStepFits([{ ...perseva, welcomed: true }], { ...perseva, welcomed: true })).toBe(false);
    expect(chiefStepFits([{ id: "research" }], undefined)).toBe(false);
  });

  it("keeps a Chief in another department out of it", () => {
    const other = { ...perseva, chiefOfStaff: false };
    expect(chiefStepFits([other, { id: "sales", chiefOfStaff: true, section: "Sales" }], other)).toBe(true);
  });
});

describe("who becomes the Chief of Staff on the first run", () => {
  type Candidate = { id: string; defaultBot?: { person?: string }; chiefOfStaff?: boolean; section?: string; hidden?: boolean };
  const perseva: Candidate = { id: "perseva", defaultBot: {}, chiefOfStaff: true };
  const research: Candidate = { id: "research" };

  it("finds the Chief in Perseva's own department, never a department's or a hidden one", () => {
    expect(chiefFor([perseva, research], perseva)?.id).toBe("perseva");
    expect(chiefFor([{ ...perseva, chiefOfStaff: false }, { ...research, chiefOfStaff: true }], perseva)?.id).toBe("research");
    expect(chiefFor([{ ...perseva, chiefOfStaff: false }, { id: "sales", section: "Sales", chiefOfStaff: true }], perseva)).toBeUndefined();
    expect(chiefFor([{ ...perseva, chiefOfStaff: false }, { id: "old", chiefOfStaff: true, hidden: true }], perseva)).toBeUndefined();
  });

  it("offers the person's own bots there to choose from, never Perseva, a hidden bot or someone else's", () => {
    const bots: Candidate[] = [perseva, research, { id: "sales", section: "Sales" }, { id: "gone", hidden: true }, { id: "ada-perseva", defaultBot: { person: "ada@example.com" } }];
    expect(chiefChoices(bots, perseva, null).map((bot) => bot.id)).toEqual(["research"]);
    expect(chiefChoices([perseva], perseva, null)).toEqual([]);
  });

  it("Create makes Perseva the Chief only where there is none, and never takes the role from a Chief someone has", () => {
    expect(createChiefPatch({ defaultBot: {} }, undefined)).toEqual({ welcomed: true, chiefOfStaff: true });
    expect(createChiefPatch({ defaultBot: {} }, perseva)).toEqual({ welcomed: true });
    expect(createChiefPatch({ defaultBot: {}, sidebarHidden: true }, perseva), "back in the sidebar").toEqual({ welcomed: true, sidebarHidden: false });
  });
});
