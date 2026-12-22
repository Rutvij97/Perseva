// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { ARRIVAL_WHAT_MAX_CHARS, ARRIVALS_PER_PERSON_MESSAGE, arrivals, arrivalText, ARRIVES_NEXT_STEP, mayContinue, RESTARTS_NEXT_STEP } from "./arrival.ts";

describe("a change that loads only in a new step", () => {
  it("is held once, as one short line", () => {
    expect(arrivals([], "MCP server  linear\n added")).toEqual(["MCP server linear added"]);
    expect(arrivals(["MCP server linear added"], "MCP server linear added")).toEqual(["MCP server linear added"]);
    expect(arrivals(["a"], "   ")).toEqual(["a"]);
    expect(arrivals([], "x".repeat(500))[0]).toHaveLength(ARRIVAL_WHAT_MAX_CHARS);
  });

  it("lets the host start a step by itself only so many times before the person writes again", () => {
    expect(ARRIVALS_PER_PERSON_MESSAGE).toBe(2);
    expect([0, 1, 2, 3].map(mayContinue)).toEqual([true, true, false, false]);
  });

  it("starts the next step in the host's own voice and names what is loaded", () => {
    const text = arrivalText(["MCP server linear added", "MCP server notes restarted"]);
    expect(text).toContain("[Perseva: what you changed in your last step is loaded now (MCP server linear added; MCP server notes restarted). This is not a message from the person.]");
    expect(text).toContain("Carry on with the work it was for.");
  });

  it("tells the bot in the step itself to finish, never to ask the person for a message", () => {
    for (const note of [ARRIVES_NEXT_STEP, RESTARTS_NEXT_STEP]) {
      expect(note).toContain("starts by itself");
      expect(note).not.toMatch(/next turn|next message/i);
    }
    expect(ARRIVES_NEXT_STEP).toContain("do not ask the person to send a message");
    expect(ARRIVES_NEXT_STEP).toContain("do not look for them");
  });
});
