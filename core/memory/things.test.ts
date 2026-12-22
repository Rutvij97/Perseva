// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { connected, mentioned, parseThing, rememberThing, serializeThing, thingCard, thingFile, thingFiles, thingPath, thingsIn, type Thing, type ThingResult } from "./things.ts";

const ok = (result: ThingResult): Thing => {
  if (!result.ok) throw new Error(result.message);
  return result.thing;
};
const TODAY = "2026-11-12";
const anika = ok(rememberThing([], { name: "Anika Rao", kind: "person", aliases: ["Anika", "the finance lead"], summary: "Finance lead; approves invoices over 5,000 euros.", relates: [{ how: "works at", to: "Northwind" }] }, TODAY));
const northwind = ok(rememberThing([anika], { name: "Northwind", kind: "organisation", aliases: ["NW"], summary: "Our largest client." }, TODAY));
const ben = ok(rememberThing([anika, northwind], { name: "Ben Ortiz", kind: "person", aliases: ["Ben"], relates: [{ how: "reports to", to: "Anika Rao" }] }, TODAY));
const ALL = [anika, northwind, ben];

describe("a thing's file", () => {
  it("is plain text a person can read and edit, and reads back the same", () => {
    const text = serializeThing(anika);
    expect(text).toBe("# Anika Rao\nkind: person\naliases: Anika, the finance lead\nsummary: Finance lead; approves invoices over 5,000 euros.\n\n## Relations\n- works at [[Northwind]] (2026-11-12)\n");
    expect(parseThing({ text })).toEqual(anika);
    expect(parseThing({ text: serializeThing(northwind) })).toEqual(northwind);
  });

  it("takes a hand edit: a new alias, a new relation without a date", () => {
    const edited = parseThing({ text: "# Anika Rao\nkind: person\naliases: Anika, A. Rao\n\n## Relations\n- works at [[Northwind]] (2026-11-12)\n- mentors [[Ben Ortiz]]\n" })!;
    expect(edited.aliases).toEqual(["Anika", "A. Rao"]);
    expect(edited.relations).toEqual([{ how: "works at", to: "Northwind", on: "2026-11-12" }, { how: "mentors", to: "Ben Ortiz" }]);
  });

  it("is not a thing without a name and a known kind, whatever the file is called", () => {
    expect(parseThing({ text: "# Recipes\n- Dal: red lentils" })).toBeNull();
    expect(parseThing({ text: "kind: person\nno heading" })).toBeNull();
    expect(parseThing({ text: "# X\nkind: spaceship" })).toBeNull();
    expect(thingsIn([{ id: "memory/a.md", title: "a", text: "# Recipes" }, { id: "memory/thing-nw.md", title: "nw", text: serializeThing(northwind) }])).toEqual([northwind]);
  });

  it("lives at a path made of its name in plain letters", () => {
    expect(thingPath("Anika Rao")).toBe("memory/thing-anika-rao.md");
    expect(thingPath("Zürich Büro №3")).toMatch(/^memory\/thing-zurich-buro-no3-[a-z0-9]+\.md$/);
    expect(thingPath("!!!")).toBe("memory/thing-unnamed.md");
  });
});

describe("remembering a thing", () => {
  it("adds to what is known without losing what was there, and does not repeat itself", () => {
    const more = ok(rememberThing(ALL, { name: "anika rao", aliases: ["Anika", "A. Rao"], relates: [{ how: "works at", to: "Northwind" }, { how: "approves invoices for", to: "Northwind" }] }, "2026-12-01"));
    expect(more.name).toBe("Anika Rao");
    expect(more.aliases).toEqual(["Anika", "the finance lead", "A. Rao"]);
    expect(more.relations).toEqual([{ how: "works at", to: "Northwind", on: TODAY }, { how: "approves invoices for", to: "Northwind", on: "2026-12-01" }]);
    expect(more.summary).toBe(anika.summary);
    expect(rememberThing(ALL, { name: "Anika Rao", summary: "Now CFO." }, TODAY)).toMatchObject({ ok: true, created: false, thing: { summary: "Now CFO." } });
  });

  it("never merges two things by guess: a name that is another's alias is refused, and so is an alias already taken", () => {
    expect(rememberThing(ALL, { name: "Anika", kind: "person" }, TODAY)).toEqual({ ok: false, message: '"Anika" is another name of Anika Rao. Add to Anika Rao, or use a name that tells them apart if this is someone or something else.' });
    expect(rememberThing(ALL, { name: "Anika Sharma", kind: "person", aliases: ["Anika"] }, TODAY)).toMatchObject({ ok: false, message: expect.stringContaining('"Anika" already names Anika Rao') });
    expect(rememberThing(ALL, { name: "Anika Sharma", kind: "person", aliases: ["Northwind"] }, TODAY)).toMatchObject({ ok: false });
    expect(rememberThing(ALL, { name: "Anika Sharma", kind: "person" }, TODAY)).toMatchObject({ ok: true, created: true });
  });

  it("needs a name, a kind for a new thing, and whole relations", () => {
    expect(rememberThing([], { name: "  " }, TODAY)).toMatchObject({ ok: false });
    expect(rememberThing([], { name: "Lisbon office" }, TODAY)).toMatchObject({ ok: false, message: expect.stringContaining("what kind of thing") });
    expect(rememberThing([], { name: "X", kind: "spaceship" as never }, TODAY)).toMatchObject({ ok: false });
    expect(rememberThing(ALL, { name: "Anika Rao", relates: [{ how: "", to: "Northwind" }] }, TODAY)).toMatchObject({ ok: false });
    expect(rememberThing(ALL, { name: "Anika Rao", relates: [{ how: "is", to: "Anika Rao" }] }, TODAY)).toMatchObject({ ok: false, message: "A thing does not relate to itself." });
  });
});

describe("what a text speaks of", () => {
  it("finds a thing by its name or by another name, as whole words, whatever the case", () => {
    expect(mentioned("Did anika approve it?", ALL)).toEqual([anika]);
    expect(mentioned("Ask the finance lead and NW.", ALL)).toEqual([anika, northwind]);
    expect(mentioned("We went to Benin with a banner.", ALL)).toEqual([]);
    expect(mentioned("", ALL)).toEqual([]);
  });

  it("a name two things share points at neither", () => {
    const other = ok(rememberThing([northwind], { name: "Ben Carter", kind: "person" }, TODAY));
    const shared: Thing[] = [{ ...ben }, { ...other, aliases: ["Ben"] }];
    expect(mentioned("Ask Ben.", shared)).toEqual([]);
    expect(mentioned("Ask Ben Carter.", shared).map((thing) => thing.name)).toEqual(["Ben Carter"]);
  });
});

describe("what a text speaks of, in a script written without spaces", () => {
  it("finds a name wherever it is written, since nothing marks where a word ends", () => {
    const wang: Thing = { name: "王芳", kind: "person", aliases: ["芳姐"], summary: "", relations: [] };
    const sato: Thing = { name: "佐藤", kind: "person", aliases: ["サトウ"], summary: "", relations: [] };
    const kitti: Thing = { name: "กิตติ", kind: "person", aliases: [], summary: "", relations: [] };
    const all = [wang, sato, kitti];
    expect(mentioned("王芳是我的会计师", all)).toEqual([wang]);
    expect(mentioned("请问芳姐今天在吗？", all)).toEqual([wang]);
    expect(mentioned("会計士は佐藤さんです", all)).toEqual([sato]);
    expect(mentioned("サトウさんに電話して", all)).toEqual([sato]);
    expect(mentioned("นักบัญชีของฉันคือคุณกิตติ", all)).toEqual([kitti]);
    expect(mentioned("今天天气很好", all)).toEqual([]);
  });

  it("still takes a Latin name as a whole word only", () => {
    const al: Thing = { name: "Alma", kind: "person", aliases: [], summary: "", relations: [] };
    expect(mentioned("The Almanac is late", [al])).toEqual([]);
    expect(mentioned("Ask Alma, 她知道", [al])).toEqual([al]);
  });
});

describe("what a thing connects to", () => {
  it("follows relations one step, in both directions, by name or alias", () => {
    expect(connected(anika, ALL).map((link) => link.how)).toEqual(["Anika Rao works at Northwind", "Ben Ortiz reports to Anika Rao"]);
    expect(connected(northwind, ALL).map((link) => link.thing.name)).toEqual(["Anika Rao"]);
    const viaAlias = ok(rememberThing(ALL, { name: "Q4 audit", kind: "project", relates: [{ how: "is owned by", to: "the finance lead" }] }, TODAY));
    expect(connected(viaAlias, [...ALL, viaAlias]).map((link) => link.thing.name)).toEqual(["Anika Rao"]);
  });

  it("is carried as a short card: what it is, its other names, and its connections", () => {
    expect(thingCard(anika, ALL)).toBe([
      "Anika Rao (person; also Anika, the finance lead): Finance lead; approves invoices over 5,000 euros.",
      "  Anika Rao works at Northwind.",
      "  Ben Ortiz reports to Anika Rao.",
    ].join("\n"));
    const loose = ok(rememberThing(ALL, { name: "Lisbon office", kind: "place", relates: [{ how: "is leased from", to: "Atlas Realty" }] }, TODAY));
    expect(thingCard(loose, ALL)).toBe("Lisbon office (place)\n  Lisbon office is leased from Atlas Realty.");
  });
});

describe("a thing's file", () => {
  it("keeps a plain Latin name readable and unchanged, and an accented one readable with a mark of its own", () => {
    expect(thingPath("Anika Rao")).toBe("memory/thing-anika-rao.md");
    expect(thingPath("Müller GmbH")).toMatch(/^memory\/thing-muller-gmbh-[a-z0-9]+\.md$/);
    expect(thingPath("Anika Rao", true)).toMatch(/^memory\/thing-anika-rao-[a-z0-9]+\.md$/);
  });

  it("is the file the thing was read from, and a new thing never takes a file another thing is kept in", () => {
    const jose: Thing = { name: "José", kind: "person", aliases: [], summary: "The accountant.", relations: [] };
    const files = thingFiles([{ id: "memory/thing-jose.md", title: "José", text: serializeThing(jose) }, { id: "memory/notes.md", title: "Notes", text: "# Notes" }]);
    expect(thingFile("José", files)).toBe("memory/thing-jose.md");
    expect(thingFile("Jose", files)).toMatch(/^memory\/thing-jose-[a-z0-9]+\.md$/);
    expect(thingFile("Anika Rao", files)).toBe("memory/thing-anika-rao.md");
    expect(thingFile("Jose", new Map())).toBe("memory/thing-jose.md");
  });

  it("never shares a file between two names, in any script or at any length", () => {
    const names = ["अनिका राव", "राज मेहता", "田中太郎", "Straße 1", "Strasse 1", "José", "Jose", "Müller", "Muller", "x".repeat(70), "x".repeat(71), "!!!"];
    const paths = names.map((name) => thingPath(name));
    expect(new Set(paths).size).toBe(names.length);
    for (const path of paths) expect(path).toMatch(/^memory\/thing-[a-z0-9-]{1,64}\.md$/);
    expect(thingPath("अनिका राव")).toBe(thingPath("  अनिका   राव "));
  });
});

describe("short names", () => {
  const it_ = { name: "IT", kind: "organisation" as const, aliases: [], summary: "", relations: [] };
  const al = { name: "Al", kind: "person" as const, aliases: [], summary: "", relations: [] };
  it("a name of two letters is spoken of only as it is written, never by the everyday word it shares letters with", () => {
    expect(mentioned("Ask IT to reset it", [it_, al])).toEqual([it_]);
    expect(mentioned("did it work, al fresco?", [it_, al])).toEqual([]);
    expect(mentioned("Al said yes", [it_, al])).toEqual([al]);
  });
});

