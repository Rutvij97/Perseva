import { describe, expect, it } from "vitest";

import { factWords, planLearned } from "./profile-learned.ts";

const from = { botId: "b1", botName: "Explorer" };
const texts = (facts: ReturnType<typeof planLearned>) => facts.map((fact) => fact.text);

describe("a fact learned twice in other words", () => {
  it("is one fact: whose it is and the joining words do not count, and a price reads the same with its sign or its word", () => {
    expect(factWords("Server budget is $12/month.")).toBe(factWords("The person's server budget is 12 dollars a month."));
    expect(factWords("Wants distances given in metric units.")).toBe(factWords("The person wants distances in metric units."));
    expect(factWords("The user prefers replies in 20% fewer words")).toBe(factWords("Wants replies in 20 percent fewer words."));
  });

  it("stays two facts when a word that carries meaning differs: the thing, the number, or a not", () => {
    const different: Array<[string, string]> = [
      ["Wants distances in metric units.", "Wants temperatures in metric units."],
      ["Server budget is $12/month.", "Server budget is $120/month."],
      ["Wants meetings on Fridays.", "Wants no meetings on Fridays."],
      ["Works with Anna on invoices.", "Works with Bob on invoices."],
      ["The budget is -10 degrees.", "The budget is 10 degrees."],
    ];
    for (const [one, other] of different) expect(factWords(one), `${one} | ${other}`).not.toBe(factWords(other));
  });

  it("is not judged by fewer than three words that carry meaning", () => {
    expect(factWords("Wants metric units.")).toBe("");
    expect(factWords("Lives in Pune.")).toBe("");
  });

  it("is kept once: against what the profile already says, and within one batch", () => {
    const profile = "- 2026-11-27 · learned by Explorer · Server budget is $12/month.";
    expect(texts(planLearned(from, ["The person's server budget is 12 dollars a month.", "Wants distances given in metric units.", "The person wants distances in metric units."], profile, "2026-11-28")))
      .toEqual(["Wants distances given in metric units."]);
    expect(texts(planLearned(from, ["Lives in Pune.", "Lives in Pune", "Lives in Mumbai."], "", "2026-11-28"))).toEqual(["Lives in Pune.", "Lives in Mumbai."]);
  });
});
