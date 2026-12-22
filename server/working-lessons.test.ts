import { describe, expect, it } from "vitest";

import { workingLessons, workingRules, writesWorkingSkill } from "./working-lessons.ts";

const SKILL = "---\nname: how-i-work\ndescription: How I work for this person.\n---\n# How I work\n\n- Lead with the answer.\n- Check a figure against its source before giving it.\n";

describe("workingRules", () => {
  it("is the skill without its frontmatter and title", () => {
    expect(workingRules(SKILL)).toBe("- Lead with the answer.\n- Check a figure against its source before giving it.");
    expect(workingRules("- no frontmatter")).toBe("- no frontmatter");
    expect(workingRules("---\nname: how-i-work\n---\n")).toBe("");
  });

  it("never grows past the skill's limit", () => {
    expect(workingRules(`---\nname: how-i-work\n---\n${"- rule\n".repeat(2000)}`).length).toBeLessThanOrEqual(2500);
  });
});

describe("workingLessons", () => {
  it("is put after the index only for a bot that has the skill switched on", () => {
    const text = workingLessons("b", { has: () => true, read: () => SKILL });
    expect(text.startsWith("\n\nHow you work")).toBe(true);
    expect(text).toContain("- Lead with the answer.");
    expect(text).not.toContain("description:");
    expect(workingLessons("b", { has: () => false, read: () => SKILL })).toBe("");
  });

  it("is nothing when the skill is empty, missing or cannot be read", () => {
    expect(workingLessons("b", { has: () => true, read: () => null })).toBe("");
    expect(workingLessons("b", { has: () => true, read: () => "---\nname: how-i-work\n---\n# How I work\n" })).toBe("");
    expect(workingLessons("b", { has: () => true, read: () => { throw new Error("gone"); } })).toBe("");
  });
});

describe("writesWorkingSkill", () => {
  it("knows the always-read skill by the name a write gives it or the name in its text", () => {
    expect(writesWorkingSkill(SKILL)).toBe(true);
    expect(writesWorkingSkill("---\nname: weekly-report\ndescription: x\n---\nbody", " How-I-Work ")).toBe(true);
    expect(writesWorkingSkill("---\nname: weekly-report\ndescription: x\n---\nbody", "weekly-report")).toBe(false);
    expect(writesWorkingSkill("no frontmatter")).toBe(false);
  });
});
