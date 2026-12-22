// Copyright (c) 2026 the Perseva authors.
import type { ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";

import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { PASS } from "../routes/table.ts";
import { createCoreGoalRoutes } from "./goal-routes.ts";
import { createCoreHost } from "./host.ts";

function setup(core = true) {
  let n = 0;
  const host = createCoreHost({
    dataDir: "/data", fs: memoryFs(), clock: manualClock(), newId: () => `id${++n}`,
    knows: () => core, canStart: () => true, startTurn: async () => {}, caps: () => ({ install: { work: 1_000_000, background: 1_000 } }), schedule: () => {},
  });
  const call = async (method: string, path: string, body: unknown, forThread = "t1") => {
    let answered: { status: number; body: any } | undefined;
    const route = createCoreGoalRoutes({ host, botId: "b1", threadId: forThread, readBody: async () => body });
    const out = await route({ method, path, res: {} as ServerResponse, json: ((_res: ServerResponse, status: number, payload: unknown) => { answered = { status, body: payload }; }) as never });
    return out === PASS && !answered ? PASS : answered!;
  };
  return { host, call };
}

describe("the route behind the harness's own tools", () => {
  it("leaves every other path and method to the routes after it", async () => {
    const { call } = setup();
    expect(await call("GET", "/api/internal/core/tool", null)).toBe(PASS);
    expect(await call("POST", "/api/internal/core/tools", { tool: "goal_read" })).toBe(PASS);
    expect(await call("POST", "/api/internal/tool-result", {})).toBe(PASS);
  });

  it("runs the tool for the bot and conversation the caller's capability names, never ones the body names", async () => {
    const { host, call } = setup();
    const opened = await call("POST", "/api/internal/core/tool", { tool: "goal_open", input: { objective: "Send three", done_when: "sent", items: ["a"] }, botId: "someone-else", threadId: "another-thread" });
    expect(opened).toMatchObject({ status: 200, body: { text: expect.stringContaining("Goal (active): Send three") } });
    expect(host.goals.current("t1")).toMatchObject({ botId: "b1", conversationId: "t1" });
    expect(host.goals.current("another-thread")).toBeUndefined();
  });

  it("answers a tool's own refusal as a result the bot reads, not as a failed request", async () => {
    const { call } = setup();
    expect(await call("POST", "/api/internal/core/tool", { tool: "goal_finish", input: { outcome: "completed", delivered: true, checked: "whole", evidence: "x" } })).toEqual({ status: 200, body: { text: "This conversation has no goal. Open one with goal_open.", isError: true } });
    expect(await call("POST", "/api/internal/core/tool", { tool: "no_such_tool", input: {} })).toEqual({ status: 200, body: { text: "Unknown tool no_such_tool.", isError: true } });
  });

  it("refuses a bot that is not on the harness, and a body with no tool named", async () => {
    expect(await setup(false).call("POST", "/api/internal/core/tool", { tool: "goal_read" })).toEqual({ status: 403, body: { error: "No such bot." } });
    const { call } = setup();
    for (const body of [null, {}, { tool: 7 }, "goal_read", ["goal_read"]]) expect(await call("POST", "/api/internal/core/tool", body)).toEqual({ status: 400, body: { error: "tool is required" } });
  });

  it("refuses a conversation id that could not be a folder's name", async () => {
    const { call } = setup();
    await expect(call("POST", "/api/internal/core/tool", { tool: "note", input: { kind: "decision", text: "x" } }, "../../etc")).rejects.toThrow("not a conversation id");
  });
});
