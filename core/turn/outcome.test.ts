// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { settle, type EngineEnding } from "./outcome.ts";

const clean: EngineEnding = { unfinishedToolCalls: 0 };

describe("settle", () => {
  it("is a reply when the engine delivered one", () => {
    expect(settle({ ending: { ...clean, replyMessageId: "m1", stopReason: "end_turn" } })).toEqual({ kind: "replied", messageId: "m1" });
  });

  it("never ends with nothing: an empty ending is a no-reply failure", () => {
    expect(settle({ ending: { ...clean, stopReason: "end_turn" } })).toEqual({ kind: "failed", failure: "no-reply", detail: "The turn ended without a reply." });
    expect(settle({ ending: { ...clean, replyMessageId: "   " } }).kind).toBe("failed");
  });

  it("is silent only when the turn was admitted as one that may be", () => {
    expect(settle({ ending: clean, mayBeSilent: { why: "nothing new" } })).toEqual({ kind: "silent_by_design", why: "nothing new" });
  });

  it("an open wait wins over a reply, so a question is never reported as finished work", () => {
    expect(settle({ ending: { ...clean, replyMessageId: "m1" }, openWait: { on: "person", ref: "q1" } })).toEqual({ kind: "waiting", on: "person", ref: "q1" });
  });

  it("a stop by the harness wins over everything the engine said", () => {
    const outcome = settle({ ending: { ...clean, replyMessageId: "m1", limitReached: true }, stoppedBy: { by: "person", detail: "Stopped by you." } });
    expect(outcome).toEqual({ kind: "stopped", by: "person", detail: "Stopped by you." });
  });

  it.each([
    [{ ...clean, limitReached: true }, "limit"],
    [{ ...clean, stopReason: "error" as const, errorDetail: "boom" }, "engine"],
    [{ ...clean, stopReason: "interrupted" as const }, "engine"],
    [{ ...clean, replyMessageId: "m1", unfinishedToolCalls: 2 }, "tool"],
  ])("reports a failure with its kind and words (%#)", (ending, failure) => {
    const outcome = settle({ ending });
    expect(outcome.kind).toBe("failed");
    expect(outcome).toMatchObject({ failure });
  });

  it("keeps the engine's own error words", () => {
    expect(settle({ ending: { ...clean, stopReason: "error", errorDetail: " rate limited " } })).toMatchObject({ detail: "rate limited" });
  });

  it("a limit is a failure even when partial text arrived", () => {
    expect(settle({ ending: { ...clean, replyMessageId: "m1", limitReached: true } })).toMatchObject({ kind: "failed", failure: "limit" });
  });
});

