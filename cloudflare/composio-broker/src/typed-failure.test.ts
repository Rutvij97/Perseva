// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { failedToolResult, failureOf, RETRY_AFTER_MAX_S, retryAfterSeconds, toolCallId } from "./typed-failure";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("the kind of a failed relay", () => {
  it("is quota for a rate limit, with how long to wait when the service said", () => {
    expect(failureOf(429, "30")).toMatchObject({ ok: false, kind: "quota", retry_after: 30 });
    expect(failureOf(429, "30")!.message).toContain("may work again in 30 seconds");
    expect(failureOf(402)).toMatchObject({ kind: "quota" });
    expect(failureOf(429)).not.toHaveProperty("retry_after");
    expect(failureOf(429)!.message).toContain("Use another source");
  });

  it("is blocked for a refusal, and says it is not a sign-in the person can fix", () => {
    for (const status of [401, 403]) {
      expect(failureOf(status, "30")).toEqual({ ok: false, kind: "blocked", message: expect.stringContaining("not a sign-in the person can fix") });
    }
  });

  it("is transient for no answer, a timeout or a fault of the service", () => {
    for (const status of [0, 408, 425, 500, 502, 503, 504, 599]) expect(failureOf(status)).toMatchObject({ kind: "transient", message: expect.stringContaining("once more") });
  });

  it("is nothing for a status that is not the service failing", () => {
    for (const status of [200, 202, 400, 404, 410, 413, 422]) expect(failureOf(status)).toBeNull();
  });

  it("reads Retry-After as seconds or as a date, and never trusts a wild one", () => {
    const now = Date.parse("2026-11-14T12:00:00Z");
    expect(retryAfterSeconds("120", now)).toBe(120);
    expect(retryAfterSeconds("Sat, 14 Nov 2026 12:00:45 GMT", now)).toBe(45);
    expect(retryAfterSeconds("Sat, 14 Nov 2026 11:00:00 GMT", now)).toBeUndefined();
    expect(retryAfterSeconds("999999999", now)).toBe(RETRY_AFTER_MAX_S);
    for (const none of [null, "", "soon", "0", "-5"]) expect(retryAfterSeconds(none, now)).toBeUndefined();
  });
});

describe("which request is one tool call", () => {
  it("is a single tools/call with an id, and nothing else", () => {
    expect(toolCallId(bytes('{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"GMAIL_FETCH_EMAILS"}}'))).toBe(7);
    expect(toolCallId(bytes('{"jsonrpc":"2.0","id":"a-1","method":"tools/call"}'))).toBe("a-1");
    for (const other of [
      '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{}}',
      '{"jsonrpc":"2.0","method":"tools/call"}',
      '{"jsonrpc":"2.0","id":null,"method":"tools/call"}',
      '[{"jsonrpc":"2.0","id":1,"method":"tools/call"}]',
      "not json", "", "null", '"tools/call"',
    ]) expect(toolCallId(bytes(other)), other).toBeNull();
  });
});

describe("the failure as the call's own result", () => {
  it("answers 200 with an error result whose first line is the fields as JSON", async () => {
    const response = failedToolResult(7, failureOf(429, "30")!);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    const body = await response.json() as { jsonrpc: string; id: number; result: { isError: boolean; content: Array<{ type: string; text: string }> } };
    expect(body).toMatchObject({ jsonrpc: "2.0", id: 7, result: { isError: true } });
    const [first, ...rest] = body.result.content[0]!.text.split("\n");
    expect(JSON.parse(first!)).toEqual({ ok: false, kind: "quota", retry_after: 30 });
    expect(rest.join("\n")).toContain("Do not repeat it in a loop.");
  });
});
