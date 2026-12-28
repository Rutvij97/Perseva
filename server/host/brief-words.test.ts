import { describe, expect, it } from "vitest";

import en from "../../src/locales/en.json" with { type: "json" };
import { briefWords } from "./brief-words.ts";

describe("brief words", () => {
  const language = undefined, catalog = en;
  it("keeps retry wording in sync with the catalog", () => {
    expect(briefWords(language).tryAgainSoon).toBe(catalog["brief.row.tryAgainSoon"]);
  });

  it.each([0, 1, 3, 40])("keeps the caption for %i chats in sync with the catalog", (count) => {
    expect(briefWords(language).noticedAcross(count)).toBe(catalog["brief.row.noticedAcross"].replace("{count}", String(count)));
  });
});

describe("brief rows", () => {
  const words = briefWords(undefined);

  it("keeps static rows in sync with the catalog", () => {
    expect(words.intro).toBe(en["brief.card.intro"]);
    expect(words.needsYou).toBe(en["brief.card.needsYou"]);
    expect(words.nothingNeedsYou).toBe(en["brief.card.nothingNeedsYou"]);
    expect(words.waitingMany).toBe(en["brief.card.waitingMany"]);
    expect(words.didNotFinish).toBe(en["brief.row.didNotFinish"]);
    expect(words.unsorted).toBe(en["brief.row.unfenced"]);
    expect(words.signInAgain).toBe(en["brief.row.signInAgain"]);
  });

  it.each([0, 1, 3, 40])("keeps the backlog for %i emails in sync with the catalog", (count) => {
    const key = count === 1 ? "brief.card.waitingOne" : "brief.card.waitingOther";
    expect(words.waitingCount(count)).toBe(en[key].replace("{count}", String(count)));
  });

  it("keeps app and bot details in sync with the catalog", () => {
    expect(words.draftReply("Ada")).toBe(en["brief.card.draftReply"].replace("{who}", "Ada"));
    expect(words.couldNotRead("Gmail")).toBe(en["brief.row.cantRead"].replace("{app}", "Gmail"));
    expect(words.unsortedNote("Scout")).toBe(en["brief.row.unfencedNote"].replace("{name}", "Scout"));
    expect(words.unpreparedNote("Scout")).toBe(en["brief.row.unpreparedNote"].replace("{name}", "Scout"));
  });

  it("keeps calendar overlaps in sync with the catalog", () => {
    expect(words.overlap("Planning", "Review")).toBe(en["brief.row.clash"].replace("{first}", "Planning").replace("{second}", "Review"));
  });
});
