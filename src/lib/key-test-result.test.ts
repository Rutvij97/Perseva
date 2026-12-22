import { expect, it } from "vitest";

import { keyTestResult } from "./key-test-result";

it("a saved key's check follows the key test: ok, rejected, or not verified when the provider could not be asked", () => {
  expect(keyTestResult({ ok: true, check: "authentication" } as never)).toBe("ok");
  expect(keyTestResult({ ok: false, reason: "rejected" })).toBe("rejected");
  expect(keyTestResult({ ok: false, reason: "unreachable" })).toBe("unverified");
  expect(keyTestResult({ ok: false, reason: "unexpected", status: 500 } as never)).toBe("unverified");
  expect(keyTestResult(null)).toBe("unverified");
});
