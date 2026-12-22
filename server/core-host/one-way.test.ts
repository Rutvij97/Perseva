// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { ONE_WAY_NOTE } from "../../core/context/rules.ts";
import { callTool, type ToolCallContext } from "../drivers/agents-call.ts";

const BASE = { bot_ids: ["bot-scout"], message: "For your records: the March figures are final." };

function context(extra: Partial<ToolCallContext> = {}, answer: Record<string, unknown> = { receipts: [{ requestId: "a1", botName: "Scout" }] }): ToolCallContext {
  return { botId: "bot-1", threadId: "thread-1", depth: 0, externalRuntime: false, sharedComputers: false, client: { api: async () => answer, apiResponse: async () => ({ ok: true, status: 200, body: {} }) }, ...extra };
}

describe("what a bot is told when it sends work one way", () => {
  it("says in the tool's result that no reply and no question can come back, and keeps what the result held", async () => {
    const sent = await callTool("coordinate_bots", { ...BASE, reply: "none" }, context());
    expect(sent.isError).toBeFalsy();
    expect(JSON.parse(sent.text)).toEqual({ receipts: [{ requestId: "a1", botName: "Scout" }], one_way: ONE_WAY_NOTE });
  });

  it("says nothing more for a send that expects an answer or for a send that failed", async () => {
    const plain = { receipts: [{ requestId: "a1", botName: "Scout" }] };
    expect(JSON.parse((await callTool("coordinate_bots", BASE, context())).text)).toEqual(plain);
    expect(JSON.parse((await callTool("coordinate_bots", { ...BASE, reply: "resume" }, context())).text)).toEqual(plain);
    const failed = await callTool("coordinate_bots", { ...BASE, reply: "none" }, context({}, { error: "That bot is not on your team." }));
    expect(failed.isError).toBe(true);
    expect(JSON.parse(failed.text)).toEqual({ error: "That bot is not on your team." });
  });
});
