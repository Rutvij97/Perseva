import { describe, expect, it } from "vitest";
import { engineStop, turnEnding, turnEndingLine } from "./turn-ending.ts";

describe("engineStop", () => {
  it("reads the stop words the engines use and copies none it does not know", () => {
    expect(engineStop(" END_TURN ")).toBe("normal");
    expect(engineStop("stop_sequence")).toBe("normal");
    expect(engineStop("max_tokens")).toBe("cut-short");
    expect(engineStop("model_context_window_exceeded")).toBe("cut-short");
    expect(engineStop("refusal")).toBe("refused");
    expect(engineStop("provider_safety")).toBe("refused");
    expect(engineStop("quota")).toBe("limit");
    expect(engineStop("auth_required")).toBe("sign-in");
    expect(engineStop("exit_before_result")).toBe("error");
    expect(engineStop("cancelled")).toBe("interrupted");
    expect(engineStop("something a provider wrote")).toBe("unrecognised");
    expect(engineStop("constructor")).toBe("unrecognised");
    expect(engineStop(null)).toBe("none");
    expect(engineStop("  ")).toBe("none");
  });
});

describe("turnEnding", () => {
  it("is finished when the turn replied, worked, or may be silent", () => {
    expect(turnEnding({ ok: true, stopReason: "end_turn", replied: true })).toEqual({ reason: "finished", engine: "normal", look: false });
    expect(turnEnding({ ok: true, stopReason: null, toolCalls: 3 }).reason).toBe("finished");
    expect(turnEnding({ ok: true, maySaySilent: true }).reason).toBe("finished");
  });

  it("is unknown, and worth a look, when a turn called done shows nothing", () => {
    expect(turnEnding({ ok: true, stopReason: "end_turn" })).toEqual({ reason: "unknown", engine: "normal", look: true });
    expect(turnEnding({ ok: true })).toEqual({ reason: "unknown", engine: "none", look: true });
    expect(turnEnding({ ok: true, stopReason: "new word", toolCalls: 0, replied: false }).reason).toBe("unknown");
  });

  it("puts a person's stop before everything else", () => {
    expect(turnEnding({ ok: false, stopReason: "interrupted", stoppedByPerson: true, limit: true })).toEqual({ reason: "person", engine: "interrupted", look: false });
  });

  it("knows a stop the app made itself from one nobody asked for", () => {
    expect(turnEnding({ ok: false, stopReason: "interrupted", stoppedByApp: true })).toEqual({ reason: "app", engine: "interrupted", look: false });
    expect(turnEnding({ ok: false, stopReason: "interrupted" }).reason).toBe("failed");
    // The engine's own word for how it stopped is not outvoted by a turn it called done.
    expect(turnEnding({ ok: true, stopReason: "interrupted", replied: true }).reason).toBe("failed");
    expect(turnEnding({ ok: true, stopReason: "error", toolCalls: 2 }).reason).toBe("failed");
    expect(turnEnding({ ok: true, stopReason: "cancelled", stoppedByApp: true, replied: true }).reason).toBe("app");
  });

  it("names the expected endings without asking for a look", () => {
    expect(turnEnding({ ok: false, limit: true, stopReason: "error" })).toMatchObject({ reason: "limit", look: false });
    expect(turnEnding({ ok: false, stopReason: "quota" })).toMatchObject({ reason: "limit", look: false });
    expect(turnEnding({ ok: false, signedOut: true })).toMatchObject({ reason: "sign-in", look: false });
    expect(turnEnding({ ok: false, stopReason: "auth_required" })).toMatchObject({ reason: "sign-in", look: false });
    expect(turnEnding({ ok: false, stopReason: "update_required" })).toMatchObject({ reason: "setup", look: false });
    expect(turnEnding({ ok: false, setup: true })).toMatchObject({ reason: "setup", look: false });
    expect(turnEnding({ ok: false, handedOn: true, stopReason: "error" })).toMatchObject({ reason: "budget", look: false });
    expect(turnEnding({ ok: false, waiting: true, stopReason: "exit_before_result" })).toMatchObject({ reason: "waiting", look: false });
  });

  it("asks for a look at the endings nobody chose", () => {
    expect(turnEnding({ ok: false, stalled: true })).toMatchObject({ reason: "stalled", look: true });
    expect(turnEnding({ ok: true, stopReason: "refusal", replied: true })).toMatchObject({ reason: "refused", look: true });
    expect(turnEnding({ ok: true, stopReason: "max_tokens", replied: true })).toMatchObject({ reason: "cut-short", look: true });
    expect(turnEnding({ ok: false, stopReason: "rpc_error" })).toMatchObject({ reason: "failed", engine: "error", look: true });
    expect(turnEnding({ ok: false, stopReason: "interrupted" })).toMatchObject({ reason: "failed", engine: "interrupted", look: true });
    expect(turnEnding({ ok: false, replied: true, toolCalls: 9 })).toMatchObject({ reason: "failed", look: true });
  });

  it("writes a log line with nothing a provider said in it", () => {
    const line = turnEndingLine(turnEnding({ ok: false, stopReason: "secret provider text sk-123" }), { threadId: "th", turnId: "tu" });
    expect(line).toBe("turn-ending reason=failed engine=unrecognised look=true thread=th turn=tu");
  });
});
