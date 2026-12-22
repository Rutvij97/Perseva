// Copyright (c) 2026 the Perseva authors.
import { expect, it } from "vitest";

import { kitChars } from "../context/prompt.ts";
import { CORE_TOOL_NAMES, CORE_TOOLS, CORE_TOOLS_BUDGET } from "./kit.ts";

it("the harness's own tools have distinct names and fit their share of the kit", () => {
  expect([...CORE_TOOL_NAMES].sort()).toEqual(["goal_finish", "goal_items", "goal_open", "goal_read", "job", "note", "remember_thing", "run_command", "soul_update"]);
  expect(CORE_TOOL_NAMES.size).toBe(CORE_TOOLS.length);
  expect(kitChars(CORE_TOOLS)).toBeLessThanOrEqual(CORE_TOOLS_BUDGET);
});
