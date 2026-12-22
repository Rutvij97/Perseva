// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { failureClass, REPEAT_LIMIT, RepeatGuard, sameArguments } from "./repeat-guard.ts";

const failed = (text: string) => ({ failed: true, text });
const worked = { failed: false, text: "Clicked e4." };

describe("the same call failing the same way", () => {
  it("is refused after three times running, and says what it failed with", () => {
    const guard = new RepeatGuard();
    for (let tries = 1; tries <= REPEAT_LIMIT; tries++) {
      expect(guard.refusal("agent_browser_click", { ref: "e4" }), `before try ${tries}`).toBeNull();
      guard.note("agent_browser_click", { ref: "e4" }, failed("The element is covered by another element.\nmore"));
    }
    const refusal = guard.refusal("agent_browser_click", { ref: "e4" });
    expect(refusal).toContain("failed 3 times running");
    expect(refusal).toContain("The element is covered by another element.");
    expect(refusal).not.toContain("more");
    // Being refused is not another try: it stays refused, and nothing else is.
    expect(guard.refusal("agent_browser_click", { ref: "e4" })).not.toBeNull();
    expect(guard.refusal("agent_browser_click", { ref: "e5" })).toBeNull();
    expect(guard.refusal("agent_browser_hover", { ref: "e4" })).toBeNull();
  });

  it("starts again after anything else: another call, the same call working, or a different failure", () => {
    for (const between of [
      (guard: RepeatGuard) => guard.note("agent_browser_snapshot", {}, { failed: false, text: "Page t1" }),
      (guard: RepeatGuard) => guard.note("agent_browser_click", { ref: "e4" }, worked),
      (guard: RepeatGuard) => guard.note("agent_browser_click", { ref: "e4" }, failed("The element ref e4 is stale")),
      (guard: RepeatGuard) => guard.note("agent_browser_click", { ref: "e7" }, failed("The element is covered by another element.")),
      (guard: RepeatGuard) => guard.clear(),
    ]) {
      const guard = new RepeatGuard();
      for (let tries = 0; tries < REPEAT_LIMIT - 1; tries++) guard.note("agent_browser_click", { ref: "e4" }, failed("The element is covered by another element."));
      between(guard);
      guard.note("agent_browser_click", { ref: "e4" }, failed("The element is covered by another element."));
      expect(guard.refusal("agent_browser_click", { ref: "e4" })).toBeNull();
    }
  });

  it("counts the same failure whatever changed in its numbers, ids and addresses, and the same arguments in any order", () => {
    const guard = new RepeatGuard();
    guard.note("agent_browser_wait", { text: "Done", timeoutMs: 5000 }, failed("Waited 5000ms without every condition holding; t1 at https://shop.example/cart?step=1"));
    guard.note("agent_browser_wait", { timeoutMs: 5000, text: "Done" }, failed("Waited 5003ms without every condition holding; t2 at https://shop.example/cart?step=2"));
    guard.note("agent_browser_wait", { text: "Done", timeoutMs: 5000 }, failed("Waited 4998ms without every condition holding; t1 at https://shop.example/cart"));
    expect(guard.refusal("agent_browser_wait", { timeoutMs: 5000, text: "Done" })).not.toBeNull();
    expect(guard.refusal("agent_browser_wait", { timeoutMs: 6000, text: "Done" })).toBeNull();

    expect(failureClass("Navigation to https://a.example/x?y=1 failed: ERR_TIMED_OUT\nsecond line")).toBe("Navigation to <address> failed: ERR_TIMED_OUT");
    expect(failureClass("The element ref e12 in t3 took 1500 ms")).toBe("The element ref <id> in <id> took # ms");
    expect(sameArguments({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: null } })).toBe(sameArguments({ a: { c: null, d: [2, { y: 2, z: 1 }] }, b: 1 }));
    expect(sameArguments({ a: [1, 2] })).not.toBe(sameArguments({ a: [2, 1] }));
    expect(sameArguments(undefined)).toBe("");
  });
});
