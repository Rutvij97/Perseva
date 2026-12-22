// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createSkillShelf, namesSkill, PUT_AWAY_PER_SWEEP, toolRows, type ShelfSkill } from "./skill-shelf.ts";

const DAY = 24 * 60 * 60_000;
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "perseva-shelf-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function world(skills: ShelfSkill[]) {
  const w = { now: 1_000 * DAY, on: true, skills, away: [] as string[], refuse: new Set<string>() };
  const make = () => createSkillShelf({
    statePath: join(dir, "shelf.json"), now: () => w.now, on: () => w.on, skills: () => w.skills,
    putAway: (_botId, threadId, name, days) => {
      if (w.refuse.has(name)) return false;
      w.away.push(`${name}@${threadId}/${days}`);
      w.skills = w.skills.map((skill) => (skill.name === name ? { ...skill, enabled: false } : skill));
      return true;
    },
  });
  return { w, make, shelf: make() };
}
const learned = (name: string): ShelfSkill => ({ name, learned: true, enabled: true });

describe("telling that a turn used a skill", () => {
  it("reads the turn's own tool calls and nothing else", () => {
    const messages = [
      { kind: "activity", turnId: "t1", tool: { name: "Skill", input: '{"skill":"weekly-report"}' } },
      { kind: "activity", turnId: "t1", tool: { name: "Read", input: "notes.md", summary: "12 lines" } },
      { kind: "activity", turnId: "t1", tool: { name: "Setup", setup: true } },
      { kind: "activity", turnId: "t0", tool: { name: "Skill", input: "old" } },
      { kind: "text", turnId: "t1" },
    ];
    expect(toolRows(messages, "t1")).toEqual(['Skill {"skill":"weekly-report"}', "Read notes.md 12 lines"]);
  });

  it("matches the name standing by itself, in any case, never inside a longer name", () => {
    expect(namesSkill('Skill {"skill":"weekly-report"}', "weekly-report")).toBe(true);
    expect(namesSkill("Read .claude/skills/Weekly-Report/SKILL.md", "weekly-report")).toBe(true);
    expect(namesSkill('Skill {"skill":"weekly-report-v2"}', "weekly-report")).toBe(false);
    expect(namesSkill('Skill {"skill":"bi-weekly-report"}', "weekly-report")).toBe(false);
    expect(namesSkill("Read a+b (notes)", "a+b (notes)")).toBe(true);
  });
});

describe("putting away learned skills nobody used", () => {
  it("starts a skill's clock when it is first seen, and puts it away thirty days after its last use", () => {
    const { w, shelf } = world([learned("weekly-report"), learned("invoice-acme")]);
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual([]);
    w.now += 20 * DAY;
    expect(shelf.noteTurn("b", "thread", ['Skill {"skill":"invoice-acme"}'], { sweep: true })).toEqual([]);
    w.now += 11 * DAY;
    expect(shelf.noteTurn("b", "thread-2", [], { sweep: true })).toEqual(["weekly-report"]);
    expect(w.away).toEqual(["weekly-report@thread-2/30"]);
    // The one used on day 20 stays until day 50.
    w.now += 18 * DAY;
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual([]);
    w.now += 2 * DAY;
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual(["invoice-acme"]);
  });

  it("looks at most once a day, puts away a few at a time, the longest unused first, and only on a turn that may show it", () => {
    const { w, shelf } = world(["a", "b", "c"].map(learned));
    shelf.noteTurn("b", "thread", [], { sweep: true });
    w.now += 5 * DAY;
    shelf.noteTurn("b", "thread", ["Skill c"], { sweep: false });
    w.now += 31 * DAY;
    expect(shelf.noteTurn("b", "routine-run", [], { sweep: false })).toEqual([]);
    const first = shelf.noteTurn("b", "thread", [], { sweep: true });
    expect(first).toHaveLength(PUT_AWAY_PER_SWEEP);
    expect(first).toEqual(["a", "b"]);
    w.now += 60_000;
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual([]);
    w.now += DAY;
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual(["c"]);
  });

  it("leaves alone what is not the bot's own learning, what is already off, and every skill of a bot it is off for", () => {
    const { w, shelf } = world([{ name: "imported", learned: false, enabled: true }, { name: "off", learned: true, enabled: false }, learned("mine")]);
    shelf.noteTurn("b", "thread", [], { sweep: true });
    expect(Object.keys(shelf.uses("b"))).toEqual(["mine"]);
    w.on = false;
    w.now += 90 * DAY;
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual([]);
    w.on = true;
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual(["mine"]);
  });

  it("gives a skill that was brought back a full new period, and tries again the next day one it could not put away", () => {
    const { w, shelf } = world([learned("weekly-report"), learned("stuck")]);
    w.refuse.add("stuck");
    shelf.noteTurn("b", "thread", [], { sweep: true });
    w.now += 31 * DAY;
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual(["weekly-report"]);
    // The person presses Undo: it is on again.
    w.skills = w.skills.map((skill) => ({ ...skill, enabled: true }));
    w.now += 2 * DAY;
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual([]);
    expect(shelf.uses("b")["weekly-report"]!.usedAt).toBe(1_031 * DAY);
    w.now += 27 * DAY;
    expect(shelf.noteTurn("b", "thread", [], { sweep: true }), "day 29 after it was brought back").toEqual([]);
    w.refuse.clear();
    w.now += DAY;
    // Day 30 after it was brought back and still unused: it goes again, after the one that has waited longer.
    expect(shelf.noteTurn("b", "thread", [], { sweep: true })).toEqual(["stuck", "weekly-report"]);
  });

  it("remembers across a restart, and forgets a bot that is gone", () => {
    const { w, make, shelf } = world([learned("weekly-report")]);
    shelf.noteTurn("b", "thread", [], { sweep: true });
    w.now += 29 * DAY;
    const again = make();
    expect(again.uses("b")["weekly-report"]).toEqual({ learnedAt: 1_000 * DAY - 1 });
    w.now += 2 * DAY;
    expect(again.noteTurn("b", "thread", [], { sweep: true })).toEqual(["weekly-report"]);
    again.dropBot("b");
    expect(make().uses("b")).toEqual({});
  });
});
