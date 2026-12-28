import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});

const { variantLabel } = await import("./model-picker-reasoning");

describe("a thinking choice's words", () => {
  it("are the app's own on the chat engine, in the reader's language", () => {
    expect(variantLabel({ id: "on", label: "On" }, "openai-compat")).toBe("On");
  });
});
