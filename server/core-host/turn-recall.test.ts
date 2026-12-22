// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { nothingDelivered } from "../../core/context/prompt.ts";
import { memoryBudget } from "../../core/context/slabs.ts";
import type { MemorySource } from "../../core/memory/recall.ts";
import { serializeThing, thingPath, thingsIn, type Thing } from "../../core/memory/things.ts";
import { createTurnRecall, NEAR_THINGS_MAX, NEAR_THINGS_SHARE, nearThings } from "./turn-recall.ts";

const person = (name: string, lead?: string): Thing => ({ name, kind: "person", aliases: [], summary: "", relations: lead ? [{ how: "reports to", to: lead }] : [] });
const THINGS: Thing[] = [
  { name: "Atlas", kind: "project", aliases: ["Atlas project"], summary: "for Northfield", relations: [{ how: "is owned by", to: "Asha Menon" }, { how: "is for the client", to: "Northfield" }] },
  person("Asha Menon", "Ingrid Solberg"), person("Ingrid Solberg"),
  { name: "Northfield", kind: "organisation", aliases: [], summary: "client", relations: [{ how: "has as its contact", to: "Edda Brandt" }] },
  person("Edda Brandt"),
];
const file = (thing: Thing): MemorySource => ({ id: thingPath(thing.name), title: thing.name, text: serializeThing(thing) });
const NOTES: MemorySource = { id: "memory/log.md", title: "log", text: "# log\n\n- The Atlas review went well.\n- Lunch is at one on Fridays.\n" };
const recall = (message: string, sources: MemorySource[], slab = 9) =>
  createTurnRecall().recall({ botId: "b", sources, message, notes: [], slab, delivered: nothingDelivered(), now: 0 });

describe("what a turn is given of the things one step from the ones it names", () => {
  const sources = [...THINGS.map(file), NOTES];

  it("carries a named thing's connections' own cards, so a question through one of them can be answered", () => {
    const { text } = recall("Who does the owner of the Atlas project report to?", sources);
    expect(text).toMatch(/^- Atlas \(project/);
    expect(text).toContain("Atlas is owned by Asha Menon.");
    expect(text).toContain("Asha Menon reports to Ingrid Solberg.");
    expect(text).toContain("Northfield has as its contact Edda Brandt.");
    // Two steps away is not carried: Ingrid's and Edda's own cards are not there.
    expect(text).not.toMatch(/^- Ingrid Solberg \(person/m);
    expect(text).not.toMatch(/^- Edda Brandt \(person/m);
    // The named thing comes first, then what it connects to, then what was written about it.
    expect(text.indexOf("- Atlas (project")).toBeLessThan(text.indexOf("- Asha Menon (person"));
    expect(text.indexOf("- Asha Menon (person")).toBeLessThan(text.indexOf("The Atlas review went well."));
  });

  it("gives no such cards when the message names nothing that is kept", () => {
    expect(recall("When is lunch on Fridays?", sources).text).not.toContain("(person");
  });

  it("does not send a card again that the session already holds", () => {
    const first = recall("Tell me about the Atlas project", sources);
    const again = createTurnRecall().recall({ botId: "b", sources, message: "And the Atlas project's owner?", notes: [], slab: 9, delivered: first.delivered, now: 0 });
    expect(again.text).not.toContain("Asha Menon reports to Ingrid Solberg.");
  });

  it("takes a named thing's first connection before another's second, never a named thing itself, and at most six", () => {
    const things = thingsIn(sources);
    const named = (name: string) => things.find((thing) => thing.name === name)!;
    expect(nearThings([named("Atlas")], things).map((thing) => thing.name)).toEqual(["Asha Menon", "Northfield"]);
    expect(nearThings([named("Atlas"), named("Asha Menon")], things).map((thing) => thing.name)).toEqual(["Ingrid Solberg", "Northfield"]);
    const hub = person("Lead");
    const many = [hub, ...Array.from({ length: 10 }, (_, at) => person(`Report ${at}`, "Lead"))];
    expect(nearThings([hub], many)).toHaveLength(NEAR_THINGS_MAX);
  });

  it("keeps those cards to a third of the turn's memory, so they never crowd out what bears on the message", () => {
    const hub = person("Lead");
    const wordy = Array.from({ length: 6 }, (_, at): Thing => ({ ...person(`Report ${at}`, "Lead"), summary: "x".repeat(380) }));
    const text = recall("What does Lead do?", [hub, ...wordy].map(file), 1).text;
    const near = text.split("\n").filter((line) => /^- Report \d/.test(line)).join("\n").length;
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThanOrEqual(memoryBudget(1, 1) * NEAR_THINGS_SHARE + 6 * 2);
  });
});

describe("what counts as given to a conversation's session", () => {
  const sources = [...THINGS.map(file), NOTES];
  const offerFor = (memory: ReturnType<typeof createTurnRecall>, message: string) => {
    const got = memory.recall({ botId: "b", sources, message, notes: [], slab: 9, delivered: memory.held("t"), now: 0 });
    memory.offer("t", got.delivered);
    return got.text;
  };

  it("counts what a turn was offered once that turn reached the model", () => {
    const memory = createTurnRecall();
    expect(offerFor(memory, "Who owns the Atlas project?")).toContain("Atlas");
    memory.started("t");
    memory.ended("t", true);
    expect(offerFor(memory, "Who owns the Atlas project?")).toBe("");
  });

  it("offers it again when the turn failed before the model answered or took a step", () => {
    const memory = createTurnRecall();
    const first = offerFor(memory, "Who owns the Atlas project?");
    memory.started("t");
    memory.ended("t", false);
    expect(offerFor(memory, "Who owns the Atlas project?")).toBe(first);
    // What an earlier turn did deliver stays delivered when a later one fails.
    memory.started("t");
    memory.ended("t", true);
    offerFor(memory, "And who is Northfield's contact, Edda Brandt?");
    memory.started("t");
    memory.ended("t", false);
    expect(offerFor(memory, "Who owns the Atlas project?")).toBe("");
  });
});
