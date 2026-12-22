// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { GUEST_CLAUDE_TOOLS } from "./claude.ts";
import { guestTools } from "./claude-unusable-tools.ts";

describe("the tools a confined turn is launched with", () => {
  it("are the ones every confined turn has when nothing is kept from it", () => {
    expect(guestTools(GUEST_CLAUDE_TOOLS, undefined)).toEqual(["Read", "Grep", "Glob", "Edit", "Write", "WebSearch"]);
    expect(guestTools(GUEST_CLAUDE_TOOLS, [])).toEqual([...GUEST_CLAUDE_TOOLS]);
  });

  it("are without the ones it is kept from, and never more than a confined turn has", () => {
    expect(guestTools(GUEST_CLAUDE_TOOLS, ["WebSearch"])).toEqual(["Read", "Grep", "Glob", "Edit", "Write"]);
    expect(guestTools(GUEST_CLAUDE_TOOLS, ["Edit", "Write"])).toEqual(["Read", "Grep", "Glob", "WebSearch"]);
    expect(guestTools(GUEST_CLAUDE_TOOLS, ["WebSearch", "Edit", "Write"])).toEqual(["Read", "Grep", "Glob"]);
    expect(guestTools(GUEST_CLAUDE_TOOLS, ["Bash", "CronCreate", "Monitor"])).toEqual([...GUEST_CLAUDE_TOOLS]);
  });
});
