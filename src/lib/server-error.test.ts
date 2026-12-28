import { afterEach, describe, expect, it, vi } from "vitest";

import { serverErrorText } from "./server-error";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a refusal the server names by key", () => {

  it("words a lockout's end on this device's clock, not the server's", () => {
    const until = new Date(2026, 10, 7, 11, 19).getTime();
    expect(serverErrorText({ errorKey: "serverError.pair.tooMany", errorParams: { seconds: 300, until, time: "03:19 UTC" } }, "fallback"))
      .toBe("Too many wrong codes. Try again at 11:19 AM.");
  });
});
