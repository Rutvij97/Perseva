import { describe, expect, it } from "vitest";

import { roomResetNote } from "./room-context.ts";
import { heldMemberLine, isHeldMemberLine } from "./room-holds.ts";
import { finishedWithoutSummaryLine } from "./room-reply.ts";
import { roomTurnTimeoutMessage } from "./room-turn-timeout.ts";
import { isServerLine } from "./server-lines.ts";
import { HARNESS_NOTICE } from "./sentinel/normalize.ts";
import { toolError } from "./sentinel/detectors/tool-error.ts";
import { turnStop } from "./sentinel/detectors/turn-stop.ts";
import type { DetectorConfig, SentinelRecord } from "./sentinel/types.ts";

describe("a room's status rows", () => {
  it("say what happened to a member", () => {
    expect(heldMemberLine("Biber")).toBe("Biber is held (stopped by you) — @mention it or say resume");
    expect(finishedWithoutSummaryLine("Biber", true)).toBe("Biber finished without a summary — asking for a short result");
    expect(roomTurnTimeoutMessage("Biber", 1)).toBe("Biber's room turn made no progress for 1 minute and was stopped");
    expect(roomTurnTimeoutMessage("Biber", 20)).toBe("Biber's room turn made no progress for 20 minutes and was stopped");
    expect(roomResetNote("Biber", { reason: "threshold", percent: 92 }))
      .toBe("Biber's context was 92% full: compacted to a fresh session with the room's recent messages");
  });

  it("are recognized when read back", () => {
    expect(isHeldMemberLine(heldMemberLine("Biber"))).toBe(true);
    expect(isHeldMemberLine(heldMemberLine("Ada Lovelace"))).toBe(true);
    expect(isHeldMemberLine("Biber is busy in another conversation — skipped this round")).toBe(false);
    expect(isServerLine("server.rooms.postedIn", "Posted in Standup")).toBe(true);
    expect(isServerLine("server.rooms.postedIn", "Posted Standup")).toBe(false);
  });
});

describe("the sentinel reading a room's status rows", () => {
  const config: DetectorConfig = { queueWaitMs: 300_000, costUsd: 5, retryLoopMin: 3, now: 10_000_000 };
  // As sentinel/sources.ts reads a status row: a harness notice with the bots' names taken out.
  const notice = (id: string, text: string): SentinelRecord => ({ type: "tool", id, threadId: "room", at: 1, ok: false, tool: HARNESS_NOTICE, text });

  it("counts a stopped room turn as a timeout, and a held member as no failure", () => {
    const stopped = notice("m1", roomTurnTimeoutMessage("<bot>", 5));
    expect(turnStop.detect([stopped], config).map((one) => one.kind)).toEqual(["turn_timeout"]);
    expect(toolError.detect([stopped], config)).toEqual([]);
    expect(toolError.detect([notice("m2", heldMemberLine("<bot>"))], config)).toEqual([]);
    expect(toolError.detect([notice("m3", "A tool crashed")], config)).toHaveLength(1);
  });
});
