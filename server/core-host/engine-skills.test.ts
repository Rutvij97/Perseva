// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { withoutEngineSkills } from "../drivers/claude-unusable-tools.ts";

describe("leaving the skills an engine ships with out of a turn", () => {
  it("sets the engine's own switch, and hides by name what the switch does not cover", () => {
    expect(withoutEngineSkills(["design", "doctor"], true)).toEqual({ disableBundledSkills: true, skillOverrides: { design: "off", doctor: "off" } });
    expect(withoutEngineSkills([], true)).toEqual({ disableBundledSkills: true });
  });

  it("changes nothing for a turn that did not ask, or that lists its own tools", () => {
    expect(withoutEngineSkills(undefined, true)).toEqual({});
    expect(withoutEngineSkills(["design"], false)).toEqual({});
  });
});
