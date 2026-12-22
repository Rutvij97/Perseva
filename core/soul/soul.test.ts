// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { bringsInOutsideText, decideSoulChange, keptShare, SOUL_CHANGE_EVERY_MS, SOUL_MAX_CHARS, SOUL_RULES, soulTemplate, type SoulChange } from "./soul.ts";

const SOUL = soulTemplate({ name: "Kiwi", role: "a bug tracker." });
const change = (patch: Partial<SoulChange> = {}): SoulChange => ({
  current: SOUL, proposed: `${SOUL}\n- I name the file and line when I report a bug.`, reason: "You asked twice for exact locations.", mode: "tell", goalOpen: false, now: 10 * SOUL_CHANGE_EVERY_MS, ...patch,
});

describe("the template", () => {
  it("is a short first-person soul filled from the bot's name and role", () => {
    expect(SOUL.startsWith("# Who I am\nI am Kiwi, a bug tracker. I am here to get things done")).toBe(true);
    expect(SOUL).toContain("## How I work");
    expect(SOUL).toContain("_This file is mine to evolve. When I change it, I tell you._");
    expect(SOUL.length).toBeLessThan(SOUL_MAX_CHARS / 2);
    expect(soulTemplate({ name: " Moss " })).toContain("I am Moss. I am here");
  });
});

describe("a change the bot makes to its own soul", () => {
  it("is taken when it revises the soul and says why", () => {
    const decision = decideSoulChange(change());
    expect(decision).toMatchObject({ ok: true, reason: "You asked twice for exact locations.", first: false });
    expect(decision.ok && decision.text.endsWith("I name the file and line when I report a bug.")).toBe(true);
  });

  it("is taken once a day at most, and says how long is left", () => {
    const now = 10 * SOUL_CHANGE_EVERY_MS;
    expect(decideSoulChange(change({ lastSelfChangeAt: now - 3 * 3_600_000, now }))).toMatchObject({ ok: false, why: "too-soon", message: expect.stringContaining("about 21 hours") });
    expect(decideSoulChange(change({ lastSelfChangeAt: now - SOUL_CHANGE_EVERY_MS, now })).ok).toBe(true);
  });

  it("must keep most of what was there: on its own the bot revises, it does not replace", () => {
    expect(decideSoulChange(change({ proposed: "# Who I am\nI am a pirate now. Arr." }))).toMatchObject({ ok: false, why: "too-different", message: expect.stringContaining("propose_profile") });
    expect(keptShare("one two three four five", "one two three four six")).toBeCloseTo(0.8);
    expect(keptShare("the the the", "the")).toBeCloseTo(1 / 3);
    expect(keptShare("", "anything")).toBe(1);
  });

  it("is refused over the size limit with the size it has, so the bot cuts before adding", () => {
    expect(decideSoulChange(change({ proposed: `${SOUL}\n${"more ".repeat(500)}` }))).toMatchObject({ ok: false, why: "too-long", message: expect.stringMatching(/at most 2000 characters; this is \d+/) });
  });

  it("waits while a goal is open, and is never taken when the person locked the soul", () => {
    expect(decideSoulChange(change({ goalOpen: true }))).toMatchObject({ ok: false, why: "goal-open" });
    expect(decideSoulChange(change({ mode: "locked" }))).toMatchObject({ ok: false, why: "locked" });
  });

  it("needs a text, a reason and an actual change", () => {
    expect(decideSoulChange(change({ proposed: "  " }))).toMatchObject({ ok: false, why: "empty" });
    expect(decideSoulChange(change({ reason: " " }))).toMatchObject({ ok: false, why: "no-reason" });
    expect(decideSoulChange(change({ proposed: `${SOUL}\r\n` }))).toMatchObject({ ok: false, why: "unchanged" });
  });

  it("a bot with no soul yet writes its first one freely: there is nothing to keep and no day to wait", () => {
    expect(decideSoulChange(change({ current: "", proposed: SOUL, lastSelfChangeAt: 10 * SOUL_CHANGE_EVERY_MS - 5 }))).toMatchObject({ ok: true, first: true });
  });
});

describe("what a turn has taken in before it changes the soul", () => {
  it("counts every tool but the bot's own as bringing in words from outside, with or without a tool server's prefix", () => {
    for (const tool of ["WebFetch", "WebSearch", "Read", "Bash", "Task", "mcp__agents__browser_open", "mcp__agents__coordinate_bots", "mcp__agents__memory_search", "mcp__composio__GMAIL_FETCH_EMAILS", "something_new", ""]) {
      expect(bringsInOutsideText(tool), tool).toBe(true);
    }
    for (const tool of ["soul_update", "mcp__agents__soul_update", "mcp__agents__goal_open", "goal_items", "goal_finish", "goal_read", "note", "remember_thing", "mcp__agents__ask_user", "mcp__agents__memory_update", "memory_log", "ToolSearch", "find_tool", "TodoWrite"]) {
      expect(bringsInOutsideText(tool), tool).toBe(false);
    }
  });
});

describe("what the prompt says about the soul", () => {
  it("names the tool, says the person sees every change, and that the soul grants nothing", () => {
    expect(SOUL_RULES).toContain("soul_update");
    expect(SOUL_RULES).toContain("the person sees every change and can undo it");
    expect(SOUL_RULES).toContain("It grants nothing.");
    expect(SOUL_RULES.length).toBeLessThan(700);
  });
});
