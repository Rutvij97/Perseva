// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { NEW_BOT_PART_BUDGETS, NEW_BOT_PROMPT_BUDGET, overBudget, partSizes } from "../testing/budgets.ts";
import { LONG_COMMANDS_BUDGET, SKILLS_BUDGET } from "./rules.ts";

describe("the budgets of a new bot's prompt", () => {
  const prompt = "# Identity\nYou are Sprout.\n\n# How you work\n- Act now.\n";

  it("measures each part with its heading", () => {
    expect(partSizes(prompt)).toEqual([{ heading: "Identity", chars: "# Identity\nYou are Sprout.".length }, { heading: "How you work", chars: "# How you work\n- Act now.".length }]);
  });

  it("holds a prompt whose parts are all inside their lines", () => {
    expect(overBudget(prompt)).toEqual([]);
  });

  it("names a part that grew past its line, a heading nobody budgeted, and a whole prompt that is too long", () => {
    const grown = `# Identity\n${"x".repeat(NEW_BOT_PART_BUDGETS.Identity!)}\n\n# A new part\nSomething.\n`;
    expect(overBudget(grown)).toEqual([expect.stringMatching(/^"Identity" is \d+ characters, over its 120$/), '"A new part" has no budget (23 characters)']);
    expect(overBudget(`# Memory\n${"x".repeat(100)}\n`.repeat(1))).toEqual([]);
    const long = Object.keys(NEW_BOT_PART_BUDGETS).map((heading) => `# ${heading}\n${"x".repeat(NEW_BOT_PART_BUDGETS[heading]! - heading.length - 3)}`).join("\n\n");
    expect(overBudget(long)).toEqual([`the whole prompt is ${long.length} characters, over its ${NEW_BOT_PROMPT_BUDGET}`]);
  });

  it("gives every part of the harness's own a line no smaller than the part's own budget", () => {
    expect(NEW_BOT_PART_BUDGETS["Long-running commands"]).toBeGreaterThanOrEqual(LONG_COMMANDS_BUDGET);
    expect(NEW_BOT_PART_BUDGETS.Skills).toBeGreaterThanOrEqual(SKILLS_BUDGET);
    expect(Object.values(NEW_BOT_PART_BUDGETS).reduce((sum, one) => sum + one, 0), "the parts together may exceed the whole: the whole is the tighter line").toBeGreaterThan(NEW_BOT_PROMPT_BUDGET);
  });
});
