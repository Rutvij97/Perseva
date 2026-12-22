import { describe, expect, it, vi } from "vitest";

vi.mock("@/state/api", () => ({ api: vi.fn() }));

import type { Message } from "@/state/store";
import { wholeTranscript } from "./whole-transcript";

const message = (id: string): Message => ({ id, role: "user", kind: "text", text: id, at: 1 });

describe("the whole of a conversation, for Copy and Download", () => {
  it("is what is loaded when nothing older exists, without asking the server", async () => {
    const page = vi.fn();
    expect(await wholeTranscript({ threadId: "t", messages: [message("m3")] }, page)).toEqual([message("m3")]);
    expect(page).not.toHaveBeenCalled();
  });

  it("fetches every older page in front of what is loaded, each before the oldest it has", async () => {
    const page = vi.fn(async (path: string) => path.endsWith("before=m5")
      ? { messages: [message("m3"), message("m4")], hasMore: true }
      : { messages: [message("m1"), message("m2")], hasMore: false });
    const all = await wholeTranscript({ threadId: "th read", messages: [message("m5"), message("m6")], hasMore: true }, page);
    expect(all.map((one) => one.id)).toEqual(["m1", "m2", "m3", "m4", "m5", "m6"]);
    expect(page.mock.calls.map(([path]) => path)).toEqual([
      "/api/threads/th read/messages?limit=200&before=m5", "/api/threads/th read/messages?limit=200&before=m3",
    ]);
  });

  it("fails rather than hand over a part: a page that brings nothing new while more is promised, or none at all", async () => {
    const same = vi.fn(async () => ({ messages: [message("m5")], hasMore: true }));
    await expect(wholeTranscript({ threadId: "t", messages: [message("m5")], hasMore: true }, same)).rejects.toThrow("could not be loaded");
    expect(same).toHaveBeenCalledTimes(1);
    await expect(wholeTranscript({ threadId: "t", messages: [message("m5")], hasMore: true }, async () => { throw new Error("offline"); })).rejects.toThrow("offline");
    const endless = vi.fn(async (path: string) => ({ messages: [message(`o${path.length}-${endless.mock.calls.length}`)], hasMore: true }));
    await expect(wholeTranscript({ threadId: "t", messages: [message("m5")], hasMore: true }, endless)).rejects.toThrow("too long");
  });

  it("keeps going back when a page holds only messages it already has", async () => {
    const page = vi.fn(async (path: string) => path.endsWith("before=m5")
      ? { messages: [message("m4"), message("m6")], hasMore: true }
      : path.endsWith("before=m4") ? { messages: [message("m1")], hasMore: false } : { messages: [], hasMore: false });
    const all = await wholeTranscript({ threadId: "t", messages: [message("m5"), message("m4"), message("m6")], hasMore: true }, page);
    expect(all.map((one) => one.id)).toEqual(["m1", "m5", "m4", "m6"]);
  });

  it("leaves out the other branches of an edited conversation", async () => {
    const at = (id: string, parentId: string | null): Message => ({ ...message(id), parentId });
    const page = vi.fn(async () => ({ messages: [at("m1", null), at("m2", "m1"), at("m2-edited", "m1"), at("m3-of-edit", "m2-edited")], hasMore: false }));
    const all = await wholeTranscript({ threadId: "t", messages: [at("m3", "m2"), at("m4", "m3")], hasMore: true }, page);
    expect(all.map((one) => one.id)).toEqual(["m1", "m2", "m3", "m4"]);
  });
});
