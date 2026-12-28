import { describe, expect, it } from "vitest";

import { initialGreeting, setupRequestLine } from "./initial-greeting.ts";

describe("the line after Set me up", () => {
  it("asks for the work in the person's own words", () => {
    expect(setupRequestLine()).toBe(
      "Great. Tell me what you'd like help with, in your own words, and I'll set myself up for it. For example: \"sort my inbox every morning\" or \"research our competitors every week\".",
    );
  });
});

describe("a new bot's greeting", () => {
  it("names the person by their first name", () => {
    expect(initialGreeting("Scout", "en", "Milind Soni")).toBe("Hi Milind, I'm Scout. What would you like me to do?");
    expect(initialGreeting("Scout", undefined, "  Ana  María ")).toBe("Hi Ana, I'm Scout. What would you like me to do?");
  });

  it("names no one when the person has not given a name", () => {
    for (const person of [undefined, "", "   "]) {
      expect(initialGreeting("Scout", "en", person)).toBe("Hi, I'm Scout. What would you like me to do?");
    }
  });
});
