// Pure helpers that hold English in module-scope tables can resolve a label once at import and never follow the language.
import { describe, expect, it } from "vitest";

import { usageChip } from "./usage";

describe("usage chip", () => {
  const usage = { input: 2000, output: 500, costUsd: 0.02, turns: 2 };

  it("shows the cost", () => {
    expect(usageChip(usage)).toBe("$0.02");
  });
});
