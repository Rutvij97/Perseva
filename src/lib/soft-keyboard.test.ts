import { describe, expect, it } from "vitest";

import { INPUT_SENTINEL, typedDelta, withoutSentinel } from "./soft-keyboard";

describe("what a phone keyboard's edit sends on", () => {
  it("types only what is new, a letter at a time, while a word is composed", () => {
    expect(typedDelta("", "h")).toEqual({ back: 0, text: "h" });
    expect(typedDelta("h", "he")).toEqual({ back: 0, text: "e" });
    expect(typedDelta("hello", "hello")).toEqual({ back: 0, text: "" });
  });

  it("takes back what the keyboard rewrote, and no more", () => {
    expect(typedDelta("hello", "hell")).toEqual({ back: 1, text: "" });
    expect(typedDelta("teh", "the")).toEqual({ back: 2, text: "he" });
    expect(typedDelta("hello", "")).toEqual({ back: 5, text: "" });
  });

  it("counts a character outside the basic plane as one", () => {
    expect(typedDelta("a😀", "a")).toEqual({ back: 1, text: "" });
    expect(typedDelta("a", "a😀b")).toEqual({ back: 0, text: "😀b" });
  });

  it("reads the field's text without the character that keeps Backspace alive", () => {
    expect(withoutSentinel(`${INPUT_SENTINEL}hi`)).toBe("hi");
    expect(withoutSentinel("hi")).toBe("hi");
  });
});
