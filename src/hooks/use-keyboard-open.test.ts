import { expect, it } from "vitest";

import { keyboardOpen } from "./use-keyboard-open";

it("takes a much shorter page for a keyboard only while somebody types", () => {
  expect(keyboardOpen(460, 812, true)).toBe(true);
  expect(keyboardOpen(460, 812, false)).toBe(false);
  expect(keyboardOpen(740, 812, true)).toBe(false);
});
