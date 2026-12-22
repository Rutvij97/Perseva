// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { createSharedTurns } from "./shared-turns.ts";

function setup(over: { speaking?: boolean; wait?: "run" | "skip" | "stop"; run?: (began: () => void, failed: (why: string) => void) => Promise<unknown>; working?: boolean } = {}) {
  const line = new Map<string, Promise<void>>();
  const log: string[] = [];
  const turns = createSharedTurns<{ cancelled: boolean; botId: string }>({
    room: (threadId) => (threadId === "room-thread" ? { id: "room" } : undefined),
    working: () => over.working === true,
    begin: (_roomId, _threadId, botId) => { log.push(`begin ${botId}`); return { cancelled: false, botId }; },
    finish: (_roomId, operation) => void log.push(`finish ${operation.botId}`),
    line: { get: (threadId) => line.get(threadId), set: (threadId, next) => void line.set(threadId, next) },
    speaking: () => over.speaking === true,
    wait: async () => over.wait ?? "run",
    run: async (_roomId, _threadId, botId, text, _operation, began, failed) => {
      log.push(`run ${botId}: ${text}`);
      return over.run ? over.run(began, failed) : began();
    },
  });
  return { turns, line, log };
}

describe("a step the harness starts in a shared conversation", () => {
  it("runs behind what the conversation is doing, and is done when the engine was asked", async () => {
    const { turns, line, log } = setup();
    let release = () => {};
    line.set("room-thread", new Promise<void>((resolve) => { release = resolve; }));
    const started = turns.start("ada", "room-thread", "Goal continues.");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(log).toEqual(["begin ada"]);
    release();
    await started;
    await line.get("room-thread");
    expect(log).toEqual(["begin ada", "run ada: Goal continues.", "finish ada"]);
  });

  it("says why when the step never began: someone still speaking, the bot busy elsewhere, the engine refusing, a conversation that is gone", async () => {
    await expect(setup({ speaking: true }).turns.start("ada", "room-thread", "x")).rejects.toThrow("another bot was still speaking");
    await expect(setup({ wait: "skip" }).turns.start("ada", "room-thread", "x")).rejects.toThrow("busy elsewhere");
    await expect(setup({ run: async (_began, failed) => failed("No sign-in for this AI.") }).turns.start("ada", "room-thread", "x")).rejects.toThrow("No sign-in for this AI.");
    await expect(setup({ run: async () => { throw new Error("it broke"); } }).turns.start("ada", "room-thread", "x")).rejects.toThrow("it broke");
    await expect(setup().turns.start("ada", "elsewhere", "x")).rejects.toThrow("the conversation is gone");
  });

  it("always hands the operation back, and may start only in a conversation where nobody is at work", async () => {
    const refused = setup({ wait: "stop" });
    await expect(refused.turns.start("ada", "room-thread", "x")).rejects.toThrow();
    expect(refused.log).toEqual(["begin ada", "finish ada"]);
    expect(setup().turns.canStart("ada", "room-thread")).toBe(true);
    expect(setup({ working: true }).turns.canStart("ada", "room-thread")).toBe(false);
    expect(setup().turns.canStart("ada", "elsewhere")).toBe(false);
  });
});
