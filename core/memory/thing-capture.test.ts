// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { CAPTURED_THINGS_MAX, capturedThings, keepCaptured, statedByPerson, type CapturedThing } from "./thing-capture.ts";
import type { Thing } from "./things.ts";

const SAID = "Anika Rao is the finance lead at Northwind, our largest client. She reports to Ben Ortiz. I call her Ani.";
const anika = (more: Partial<CapturedThing> = {}): CapturedThing => ({
  name: "Anika Rao", kind: "person", evidence: "Anika Rao is the finance lead at Northwind", aliases: ["Ani"], relates: [{ how: "works at", to: "Northwind" }, { how: "reports to", to: "Ben Ortiz" }], ...more,
});

describe("what a reading of a conversation lists as things", () => {
  it("is taken from the answer's things, whatever else the answer holds", () => {
    const answer = { facts: [{ text: "ignored here" }], things: [anika(), { name: "Northwind", kind: "organisation", evidence: "Northwind, our largest client", summary: "The largest client.", from: 2 }] };
    expect(capturedThings(answer)).toEqual([anika(), { name: "Northwind", kind: "organisation", evidence: "Northwind, our largest client", summary: "The largest client.", from: 2 }]);
  });

  it("leaves out what is not a thing: no name, no evidence, an unknown kind, a broken relation", () => {
    const answer = { things: [
      { kind: "person", evidence: "x" }, { name: "A", kind: "person" }, { name: "A", kind: "robot", evidence: "x" }, "text", null, 7,
      { name: "Ben Ortiz", kind: "person", evidence: "Ben Ortiz", relates: [{ how: "", to: "Northwind" }, { how: "leads" }, "bad", { how: "leads", to: "Finance" }], aliases: [3, "", "Ben"], from: 0 },
    ] };
    expect(capturedThings(answer)).toEqual([{ name: "Ben Ortiz", kind: "person", evidence: "Ben Ortiz", aliases: ["Ben"], relates: [{ how: "leads", to: "Finance" }] }]);
  });

  it("is nothing for an answer that is a plain list, or no answer at all, and never more than a dozen", () => {
    for (const answer of [[{ text: "a fact" }], null, "text", 4, {}, { things: "many" }]) expect(capturedThings(answer)).toEqual([]);
    const many = { things: Array.from({ length: 40 }, (_, i) => ({ name: `Person ${i}`, kind: "person", evidence: `Person ${i}` })) };
    expect(capturedThings(many)).toHaveLength(CAPTURED_THINGS_MAX);
  });
});

describe("what the person's own words support", () => {
  it("is the thing they named, with the other names and relations they wrote too", () => {
    expect(statedByPerson(anika(), SAID)).toEqual(anika());
  });

  it("is nothing when they never named it, or the evidence is not their words", () => {
    expect(statedByPerson(anika({ name: "Priya Shah", evidence: "Anika Rao is the finance lead at Northwind" }), SAID)).toBeNull();
    expect(statedByPerson(anika({ evidence: "Anika Rao is the chief executive of Northwind" }), SAID)).toBeNull();
    expect(statedByPerson(anika(), "Who approves invoices at Northwind?")).toBeNull();
  });

  it("drops another name or a relation that points at something they never wrote, and never takes the reader's summary", () => {
    const stated = statedByPerson(anika({ aliases: ["Ani", "The Boss"], relates: [{ how: "works at", to: "Northwind" }, { how: "married to", to: "Sam Rao" }], summary: "Finance lead and secret shareholder." }), SAID);
    expect(stated).toEqual({ name: "Anika Rao", kind: "person", evidence: "Anika Rao is the finance lead at Northwind", aliases: ["Ani"], relates: [{ how: "works at", to: "Northwind" }] });
  });

  it("reads a name by whole words, so a longer word that holds it is not it", () => {
    expect(statedByPerson({ name: "Ben", kind: "person", evidence: "the bench" }, "Put it on the bench by the door.")).toBeNull();
  });
});

describe("adding captured things to what is known", () => {
  const TODAY = "2026-11-14";
  it("begins new things and adds to known ones, in order, so one may relate to another", () => {
    const kept = keepCaptured([], [{ name: "Northwind", kind: "organisation", evidence: "x" }, anika()], TODAY);
    expect(kept.map((one) => [one.thing.name, one.created])).toEqual([["Northwind", true], ["Anika Rao", true]]);
    expect(kept[1]!.thing).toMatchObject({ aliases: ["Ani"], relations: [{ how: "works at", to: "Northwind", on: TODAY }, { how: "reports to", to: "Ben Ortiz", on: TODAY }] });
  });

  it("adds to a thing without replacing what was known of it, and writes nothing when there is nothing new", () => {
    const known: Thing[] = [{ name: "Anika Rao", kind: "person", aliases: ["Ani"], summary: "Finance lead; approves invoices over 5,000 euros.", relations: [{ how: "works at", to: "Northwind", on: "2026-11-01" }] }];
    const kept = keepCaptured(known, [anika()], TODAY);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ created: false, thing: { summary: "Finance lead; approves invoices over 5,000 euros.", relations: [{ how: "works at", to: "Northwind", on: "2026-11-01" }, { how: "reports to", to: "Ben Ortiz", on: TODAY }] } });
    expect(keepCaptured(kept.map((one) => one.thing), [anika()], TODAY)).toEqual([]);
  });

  it("leaves out what the rules refuse, and keeps the rest: it never settles who is who", () => {
    const known: Thing[] = [{ name: "Anika Rao", kind: "person", aliases: ["Ani"], summary: "", relations: [] }];
    const kept = keepCaptured(known, [
      { name: "Ani", kind: "person", evidence: "x" },
      { name: "Annika Rau", kind: "person", evidence: "x", aliases: ["Ani"] },
      { name: "Northwind", kind: "organisation", evidence: "x" },
    ], TODAY);
    expect(kept.map((one) => one.thing.name)).toEqual(["Northwind"]);
  });
});
