// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { onSendNow, onStop, type ConversationActivity } from "./intent.ts";

const activity = (extra: Partial<ConversationActivity> = {}): ConversationActivity => ({
  turnRunning: true, engineCanSteer: true, delegated: ["a1", "a2", "a3"], jobs: ["j1"], ...extra,
});

describe("Send now", () => {
  it("interrupts only the running call where the engine can", () => {
    const effects = onSendNow(activity({ runningTool: { callId: "c9", interruptible: true } }), true);
    expect(effects.interruptCallId).toBe("c9");
    expect(effects.rerunStepWithMessageFirst).toBe(false);
    expect(effects.toolResultNote).toContain("still running");
  });

  it("stops the step and reruns with the message first where it cannot", () => {
    const effects = onSendNow(activity({ runningTool: { callId: "c9", interruptible: false } }), false);
    expect(effects).toMatchObject({ interruptCallId: null, rerunStepWithMessageFirst: true });
    expect(effects.toolResultNote).toContain("Nothing from it is still running");
  });

  it("does nothing when no step is running", () => {
    expect(onSendNow(activity(), false)).toEqual({ interruptCallId: null, rerunStepWithMessageFirst: false, toolResultNote: null });
    expect(onSendNow(activity({ turnRunning: false, runningTool: { callId: "c", interruptible: true } }), false).interruptCallId).toBeNull();
  });
});

describe("the person's Stop", () => {
  it("is the only thing that cancels delegated work and jobs", () => {
    expect(onStop({ kind: "stop", by: "person", tree: true }, activity())).toEqual({ stopTurn: true, cancelDelegated: ["a1", "a2", "a3"], cancelJobs: ["j1"], tree: true });
  });

  it("with nothing running, still cancels what the conversation owns", () => {
    expect(onStop({ kind: "stop", by: "person", tree: false }, activity({ turnRunning: false }))).toEqual({ stopTurn: false, cancelDelegated: ["a1", "a2", "a3"], cancelJobs: ["j1"], tree: false });
  });
});
