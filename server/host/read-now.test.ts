import { describe, expect, it } from "vitest";

import type { RuntimeEvent } from "../contracts.ts";
import { createReadNow, ranFor, sentNowNote, stoppedLine, type WaitingMessage } from "./read-now.ts";

const T = "thread-1";
const MIN = 60_000;

function harness(options: { held?: () => boolean } = {}) {
  let clock = 1_000_000;
  const stops: string[] = [];
  const requeued: string[] = [];
  const first = createReadNow({
    stop: async (_threadId, line) => { stops.push(line); },
    held: () => options.held?.() ?? false,
    now: () => clock,
  });
  const base = { eventId: "e", provider: "claudeAgent" as const, threadId: T, createdAt: "", turnId: "turn-1" };
  const emit = (event: RuntimeEvent) => first.onEvent(event);
  return {
    first,
    stops,
    requeued,
    async advance(ms: number) {
      clock += ms;
      await Promise.resolve();
      await Promise.resolve();
    },
    turnStarted: () => emit({ ...base, type: "turn.started" }),
    toolStarted: (itemId: string, summary = "gh run view 42; sleep 30") => emit({ ...base, type: "item.started", itemType: "tool", itemId, title: "Bash", summary }),
    toolDone: (itemId: string) => emit({ ...base, type: "item.completed", itemType: "tool", itemId, ok: true }),
    said: (delta: string) => emit({ ...base, type: "content.delta", streamKind: "assistant_text", delta }),
    turnCompleted: () => emit({ ...base, type: "turn.completed", ok: true, stopReason: "end_turn", cost: null }),
    steered: (): WaitingMessage => ({ requeue: (note) => requeued.push(note ?? "") }),
  };
}

describe("a message that waits behind a running step", () => {
  it("never stops the step by waiting, however long", async () => {
    const h = harness();
    h.turnStarted();
    h.toolStarted("poll");
    h.first.wait(T, h.steered());
    await h.advance(30 * MIN);
    expect(h.stops).toEqual([]);
    expect(h.requeued).toEqual([]);
    expect(h.first.unread(T)).toBe(true);
  });

  it("is read once the step returns and the bot speaks, and a turn that ended is forgotten", async () => {
    const h = harness();
    h.turnStarted();
    h.toolStarted("poll");
    h.first.wait(T, h.steered());
    h.toolDone("poll");
    expect(h.first.unread(T)).toBe(false);
    h.said("Yes, it is up.");
    expect(h.first.now(T)).toBe("read");
    h.turnCompleted();
    h.turnStarted();
    h.toolStarted("next");
    expect(h.first.unread(T)).toBe(false);
    expect(h.stops).toEqual([]);
  });

  it("says how long the step ran in plain words", () => {
    expect(ranFor(45_000)).toBe("45 s");
    expect(ranFor(89_000)).toBe("89 s");
    expect(ranFor(9 * MIN + 20_000)).toBe("9 min");
  });

  describe("when the person asks for their message to be read now", () => {
    it("stops the step it waits behind at once and says so to the model", async () => {
      const h = harness();
      h.turnStarted();
      h.toolStarted("build", "make all");
      await h.advance(20_000);
      h.first.wait(T, h.steered());
      await h.advance(10 * MIN);
      expect(h.stops).toEqual([]);
      expect(h.first.unread(T)).toBe(true);
      expect(h.first.now(T)).toBe("stopped");
      await h.advance(0);
      expect(h.stops).toEqual([stoppedLine(10 * MIN + 20_000)]);
      expect(h.requeued).toEqual([sentNowNote("Bash: make all", 10 * MIN + 20_000)]);
      expect(h.requeued[0]).toContain("Work you handed to others was not stopped");
      expect(h.first.unread(T)).toBe(false);
      expect(h.first.now(T)).toBe("read");
      await h.advance(0);
      expect(h.stops).toHaveLength(1);
    });

    it("stops nothing when no message waits, when no step runs, or once the engine has the message", async () => {
      const h = harness();
      expect(h.first.now(T)).toBe("read");
      h.turnStarted();
      h.toolStarted("a");
      expect(h.first.now(T)).toBe("read");
      h.toolDone("a");
      h.first.wait(T, h.steered());
      expect(h.first.unread(T)).toBe(false);
      expect(h.first.now(T)).toBe("no-step");
      h.toolStarted("b");
      h.toolStarted("c");
      h.toolDone("b");
      expect(h.first.now(T)).toBe("read");
      await h.advance(0);
      expect(h.stops).toEqual([]);
      expect(h.requeued).toEqual([]);
    });

    it("does not stop a turn that waits on the person, and can once it no longer does", async () => {
      let held = true;
      const h = harness({ held: () => held });
      h.turnStarted();
      h.toolStarted("ask");
      h.first.wait(T, h.steered());
      expect(h.first.now(T)).toBe("held");
      await h.advance(0);
      expect(h.stops).toEqual([]);
      expect(h.requeued).toEqual([]);
      held = false;
      expect(h.first.now(T)).toBe("stopped");
    });

    it("puts every waiting message back, the note on the newest only", async () => {
      const h = harness();
      h.turnStarted();
      h.toolStarted("build");
      h.first.wait(T, h.steered());
      h.first.wait(T, h.steered());
      await h.advance(5_000);
      expect(h.first.now(T)).toBe("stopped");
      expect(h.requeued).toEqual(["", sentNowNote("Bash: gh run view 42; sleep 30", 5_000)]);
    });
  });
});
