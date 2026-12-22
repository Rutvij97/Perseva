// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { soulTemplate } from "../soul/soul.ts";
import { runSoulTool, SOUL_TOOL, type SoulToolContext } from "./soul.ts";

const SOUL = soulTemplate({ name: "Kiwi", role: "a bug tracker" });
const NEXT = `${SOUL}\n- I name the file and line when I report a bug.`;

function context(patch: Partial<SoulToolContext> = {}) {
  const applied: { text: string; reason: string }[] = [];
  const ctx: SoulToolContext = { current: SOUL, mode: "tell", goalOpen: false, now: 1_000_000_000, apply: (text, reason) => { applied.push({ text, reason }); return "applied"; }, ...patch };
  return { ctx, applied };
}

describe("the soul tool", () => {
  it("is one small definition", () => {
    expect(SOUL_TOOL.name).toBe("soul_update");
    expect(SOUL_TOOL.description.length).toBeLessThan(160);
  });

  it("writes the revised soul through the port and tells the bot to say what it changed", () => {
    const { ctx, applied } = context();
    const result = runSoulTool({ new_text: NEXT, reason: "You asked twice for exact locations." }, ctx);
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain("The person has been shown the change and can undo it.");
    expect(applied).toEqual([{ text: NEXT, reason: "You asked twice for exact locations." }]);
    expect(result.changed).toEqual({ text: NEXT, reason: "You asked twice for exact locations.", state: "applied" });
  });

  it("says so when the person is asked first", () => {
    const { ctx } = context({ apply: () => "pending" });
    const result = runSoulTool({ new_text: NEXT, reason: "Clearer reports." }, ctx);
    expect(result.text).toContain("with the person to approve");
    expect(result.changed!.state).toBe("pending");
  });

  it("asks the person first after the turn has read from outside, and tells the bot that is why", () => {
    const asked: boolean[] = [];
    const { ctx } = context({ afterOutsideText: true, apply: (_text, _reason, ask) => { asked.push(ask); return ask ? "pending" : "applied"; } });
    const result = runSoulTool({ new_text: NEXT, reason: "Clearer reports." }, ctx);
    expect(asked).toEqual([true]);
    expect(result.text).toContain("because this turn read things from outside");
    expect(result.changed!.state).toBe("pending");
    const plain = context({ apply: (_text, _reason, ask) => { asked.push(ask); return "applied"; } });
    runSoulTool({ new_text: NEXT, reason: "Clearer reports." }, plain.ctx);
    expect(asked).toEqual([true, false]);
  });

  it("writes nothing when the change is refused by rule, and says why in words the bot can act on", () => {
    for (const [patch, input, words] of [
      [{ mode: "locked" as const }, { new_text: NEXT, reason: "x" }, "locked"],
      [{ goalOpen: true }, { new_text: NEXT, reason: "x" }, "A goal is open"],
      [{ lastSelfChangeAt: 1_000_000_000 - 60_000 }, { new_text: NEXT, reason: "x" }, "less than a day ago"],
      [{}, { new_text: "I am a pirate now.", reason: "x" }, "replaces most of your soul"],
      [{}, { new_text: NEXT }, "needs new_text"],
      [{}, "text", "needs new_text"],
    ] as const) {
      const { ctx, applied } = context(patch);
      const result = runSoulTool(input, ctx);
      expect(result.isError, words).toBe(true);
      expect(result.text).toContain(words);
      expect(applied).toEqual([]);
    }
  });

  it("reports a write the store refused, and counts nothing as changed", () => {
    const { ctx } = context({ apply: () => { throw new Error("this bot's profile is managed by its team"); } });
    const result = runSoulTool({ new_text: NEXT, reason: "Clearer reports." }, ctx);
    expect(result).toEqual({ text: "Your soul was not changed: this bot's profile is managed by its team", isError: true });
  });
});
