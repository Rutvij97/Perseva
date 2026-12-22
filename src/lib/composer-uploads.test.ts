import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const draftState = vi.hoisted(() => ({ replaced: true }));
const calls = vi.hoisted(() => ({ discarded: [] as string[], released: [] as string[] }));

vi.mock("./drafts", () => ({
  appendDraftAttachments: vi.fn(),
  replaceDraftAttachment: vi.fn(() => draftState.replaced),
}));
vi.mock("./composer-attachments", () => ({
  optimisticImageAttachment: () => ({ id: "chip", kind: "image", path: "", name: "photo.png" }),
  imageAttachmentFromFile: async () => ({ id: "chip", kind: "image", path: "/data/attachments/abc-123.png", name: "photo.png", previewUrl: "blob:x" }),
  handoffAttachmentImagePreview: vi.fn(),
  releaseAttachmentImagePreview: (attachment: { path: string }) => { calls.released.push(attachment.path); },
  discardUnsentUpload: (attachment: { path: string }) => { calls.discarded.push(attachment.path); },
}));

import { uploadDraftImage } from "./composer-uploads";

describe("an image added to a message being written", () => {
  beforeEach(() => { calls.discarded = []; calls.released = []; });
  afterEach(() => { draftState.replaced = true; });

  it("stays on the server when its chip is still on the message", async () => {
    await uploadDraftImage("draft", new File(["x"], "photo.png", { type: "image/png" }));
    expect(calls.discarded).toEqual([]);
  });

  it("is taken off the server when its chip was removed while it was still uploading", async () => {
    draftState.replaced = false;
    await uploadDraftImage("draft", new File(["x"], "photo.png", { type: "image/png" }));
    expect(calls.discarded).toEqual(["/data/attachments/abc-123.png"]);
    expect(calls.released).toEqual(["/data/attachments/abc-123.png"]);
  });
});
