import { describe, expect, it } from "vitest";

import { readUpTo } from "./read-up-to.ts";

const chunked = (...parts: number[]) => new Response(new ReadableStream<Uint8Array>({
  start(controller) { for (const size of parts) controller.enqueue(new Uint8Array(size).fill(7)); controller.close(); },
}));

describe("readUpTo", () => {
  it("returns a body that stays within the limit, whole", async () => {
    const bytes = await readUpTo(chunked(4, 6), 10);
    expect(bytes?.byteLength).toBe(10);
    expect(bytes?.every((byte) => byte === 7)).toBe(true);
  });

  it("stops and returns null as soon as the body passes the limit, with no length declared", async () => {
    expect(await readUpTo(chunked(4, 6, 1), 10)).toBeNull();
    expect(await readUpTo(chunked(11), 10)).toBeNull();
  });

  it("reads an answer with no body as empty", async () => {
    expect((await readUpTo(new Response(null), 10))?.byteLength).toBe(0);
  });
});
