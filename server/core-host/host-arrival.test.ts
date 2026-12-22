// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { ARRIVALS_PER_PERSON_MESSAGE } from "../../core/turn/arrival.ts";
import { createCoreHost, type CoreHostDeps, type HostEvent } from "./host.ts";

const BOT = "bot-1";
const THREAD = "thread-1";

function world(overrides: Partial<CoreHostDeps> = {}) {
  const fs = memoryFs();
  const w = { started: [] as { text: string; threadId: string }[], timers: [] as (() => void)[], busy: false, work: 1_000_000 };
  let n = 0;
  const host = createCoreHost({
    dataDir: "/data", fs, clock: manualClock(), newId: () => `id${++n}`, knows: (botId) => botId === BOT, canStart: () => !w.busy,
    startTurn: async (_botId, text, opts) => void w.started.push({ text, threadId: opts.threadId }),
    caps: () => ({ install: { work: w.work, background: 1_000 } }), schedule: (run) => void w.timers.push(run),
    engineOf: () => ({ name: "claude-main", model: "claude-sonnet-5" }),
    ...overrides,
  });
  const flush = () => { for (let i = 0; i < 50 && w.timers.length; i++) { const due = w.timers.splice(0); for (const run of due) run(); } };
  const emit = (event: HostEvent, botId = BOT) => host.onEvent(event, botId);
  /** One turn from start to end. With `byHost` it is the step the host just asked for; otherwise the person wrote. */
  const turn = (id: string, work?: () => void, more: { stopReason?: string; ok?: boolean } = {}) => {
    emit({ type: "turn.started", threadId: THREAD, turnId: id });
    work?.();
    emit({ type: "item.completed", threadId: THREAD, turnId: id, itemType: "assistant_text", text: `reply ${id}` });
    emit({ type: "turn.completed", threadId: THREAD, turnId: id, ok: more.ok ?? true, stopReason: more.stopReason ?? null, usage: { input: 1_000, output: 100, cachedInput: 800 } });
    flush();
  };
  const ledger = () => [...fs.files.entries()].filter(([path]) => path.includes("/usage/")).flatMap(([, text]) => text.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { purpose: string }));
  return Object.assign(w, { host, flush, emit, turn, ledger });
}

describe("a change that loads only in a new step", () => {
  it("is followed by a step the host starts itself once the step that made it ends", () => {
    const w = world();
    w.turn("t1", () => {
      expect(w.host.arrival(BOT, THREAD, "MCP server linear added")).toBe(true);
      expect(w.host.arrival(BOT, THREAD, "MCP server linear added")).toBe(true);
      expect(w.started, "nothing starts while the step is still running").toEqual([]);
    });
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.threadId).toBe(THREAD);
    expect(w.started[0]!.text).toContain("[Perseva: what you changed in your last step is loaded now (MCP server linear added). This is not a message from the person.]");
    // The step it started is counted as the host's own work, not as the person's turn.
    w.turn("t2");
    expect(w.ledger().map((entry) => entry.purpose)).toEqual(["tools_arrived"]);
    expect(w.started, "and is not itself followed by another").toHaveLength(1);
  });

  it("is not promised where no step of this bot is running, or where the host never speaks first", () => {
    const w = world();
    expect(w.host.arrival(BOT, THREAD, "MCP server linear added")).toBe(false);
    w.turn("t1", () => {
      expect(w.host.arrival("someone-else", THREAD, "x")).toBe(false);
      expect(w.host.arrival(BOT, "another-thread", "x")).toBe(false);
    });
    expect(w.started).toEqual([]);
    const outside = world({ mayNudge: () => false });
    outside.turn("t1", () => expect(outside.host.arrival(BOT, THREAD, "MCP server linear added")).toBe(false));
    expect(outside.started).toEqual([]);
  });

  it("is not promised when the day's budget would refuse the step", () => {
    const w = world();
    w.work = 0;
    w.turn("t1", () => expect(w.host.arrival(BOT, THREAD, "MCP server linear added")).toBe(false));
    expect(w.started).toEqual([]);
  });

  it("starts nothing after a step the person stopped or one that failed", () => {
    const stopped = world();
    stopped.turn("t1", () => expect(stopped.host.arrival(BOT, THREAD, "MCP server linear added")).toBe(true), { stopReason: "interrupted" });
    expect(stopped.started).toEqual([]);
    const failed = world();
    failed.turn("t1", () => expect(failed.host.arrival(BOT, THREAD, "MCP server linear added")).toBe(true), { ok: false, stopReason: "error" });
    expect(failed.started).toEqual([]);
    // And the next step the person starts is not told of it late.
    failed.turn("t2");
    expect(failed.started).toEqual([]);
  });

  it("is done only so many times before the person writes again", () => {
    const w = world();
    let id = 0;
    const next = () => `t${++id}`;
    w.turn(next(), () => expect(w.host.arrival(BOT, THREAD, "one")).toBe(true));
    for (let step = 1; step < ARRIVALS_PER_PERSON_MESSAGE; step++) {
      w.turn(next(), () => expect(w.host.arrival(BOT, THREAD, `more ${step}`)).toBe(true));
    }
    expect(w.started).toHaveLength(ARRIVALS_PER_PERSON_MESSAGE);
    // The last step the host started asks again: now the bot is told the old thing, and nothing starts.
    w.turn(next(), () => expect(w.host.arrival(BOT, THREAD, "a third")).toBe(false));
    expect(w.started).toHaveLength(ARRIVALS_PER_PERSON_MESSAGE);
    // The person writes: the count starts again.
    w.turn(next(), () => expect(w.host.arrival(BOT, THREAD, "after the person wrote")).toBe(true));
    expect(w.started).toHaveLength(ARRIVALS_PER_PERSON_MESSAGE + 1);
  });

  it("waits while the conversation is busy, and goes with a goal's own next step when one is open", () => {
    const w = world();
    w.turn("t1", () => {
      expect(w.host.tool(BOT, THREAD, "goal_open", { objective: "Connect and file", done_when: "filed", items: ["connect", "file"] }).isError).toBeUndefined();
      expect(w.host.arrival(BOT, THREAD, "MCP server linear added")).toBe(true);
    });
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.text).toContain("is loaded now (MCP server linear added)");
    expect(w.started[0]!.text, "the goal's own continuation carries it").toContain("Goal continues. Done 0 of 2. Next: connect.");
  });
});
