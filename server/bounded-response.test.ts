import { describe, expect, it } from "vitest";
import { bodyWithin, textWithin } from "./bounded-response.ts";

/** A body that never ends by itself: it counts what was asked of it, and whether it was hung up on. */
function endless(chunk: number) {
  const seen = { pulled: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) { seen.pulled += 1; controller.enqueue(new Uint8Array(chunk)); },
    cancel() { seen.cancelled = true; },
  }, { highWaterMark: 0 });
  return { response: new Response(body), seen };
}

describe("a response read under a limit", () => {
  it("comes back whole when it fits, and empty when there is nothing", async () => {
    expect((await bodyWithin(new Response("héllo"), 16))?.toString("utf8")).toBe("héllo");
    expect(await bodyWithin(new Response(null, { status: 204 }), 16)).toEqual(Buffer.alloc(0));
    expect(await textWithin(new Response("﻿{}"), 16, () => new Error("too large"))).toBe("{}");
  });

  it("is given up on at the limit, not read to its end", async () => {
    const { response, seen } = endless(1024);
    expect(await bodyWithin(response, 4096)).toBeNull();
    expect(seen).toEqual({ pulled: 5, cancelled: true });
  });

  it("is refused unread when it announces more than the limit", async () => {
    const { response, seen } = endless(1024);
    response.headers.set("content-length", "5000");
    expect(await bodyWithin(response, 4096)).toBeNull();
    expect(seen).toEqual({ pulled: 0, cancelled: true });
  });

  it("fails with the caller's own words", async () => {
    await expect(textWithin(endless(1024).response, 100, () => new Error("The catalog is too large"))).rejects.toThrow("The catalog is too large");
  });
});
