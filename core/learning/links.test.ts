// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { RELATIONS_MAX, thingCard, type Thing } from "../memory/things.ts";
import { SKILL_LINKS_MAX, SKILL_RELATION, skillLinks } from "./links.ts";

const thing = (name: string, extra: Partial<Thing> = {}): Thing => ({ name, kind: "organisation", aliases: [], summary: "", relations: [], ...extra });
const skill = { name: "invoice-acme", text: "---\nname: invoice-acme\ndescription: Sends the monthly invoice to Acme Corp.\n---\n\n## Procedure\n1. Ask Anika for the hours.\n2. Send it to Acme." };

describe("linking a learned skill to the things it speaks of", () => {
  it("adds the skill to each known thing the skill names, by name or by another name, and to no other", () => {
    const known = [thing("Acme Corp", { aliases: ["Acme"] }), thing("Anika Rao", { kind: "person", aliases: ["Anika"] }), thing("Northwind")];
    const linked = skillLinks(known, skill, "2026-11-14");
    expect(linked.map((one) => one.name)).toEqual(["Acme Corp", "Anika Rao"]);
    expect(linked[0]!.relations).toEqual([{ how: SKILL_RELATION, to: "invoice-acme", on: "2026-11-14" }]);
    // A turn that speaks of Acme now carries the skill's name.
    expect(thingCard(linked[0]!, known)).toContain("Acme Corp has the skill invoice-acme.");
  });

  it("keeps what was already known of the thing, and links a skill once", () => {
    const acme = thing("Acme", { summary: "Largest client.", relations: [{ how: "is a client of", to: "Us" }] });
    const [first] = skillLinks([acme], skill, "2026-11-14");
    expect(first).toMatchObject({ summary: "Largest client.", relations: [{ how: "is a client of", to: "Us" }, { how: SKILL_RELATION, to: "invoice-acme", on: "2026-11-14" }] });
    expect(skillLinks([first!], skill, "2026-11-15")).toEqual([]);
    expect(skillLinks([first!], { ...skill, name: "Invoice-Acme" }, "2026-11-15")).toEqual([]);
  });

  it("never makes a thing, links only so many, and leaves a full thing as it was", () => {
    expect(skillLinks([], skill, "2026-11-14")).toEqual([]);
    expect(skillLinks([thing("Acme")], { name: " ", text: skill.text }, "2026-11-14")).toEqual([]);
    const many = Array.from({ length: SKILL_LINKS_MAX + 3 }, (_, index) => thing(`Client${index}`));
    expect(skillLinks(many, { name: "all-clients", text: many.map((one) => one.name).join(", ") }, "2026-11-14")).toHaveLength(SKILL_LINKS_MAX);
    const full = thing("Acme", { relations: Array.from({ length: RELATIONS_MAX }, (_, index) => ({ how: "knows", to: `Person ${index}` })) });
    expect(skillLinks([full], skill, "2026-11-14")).toEqual([]);
  });
});
