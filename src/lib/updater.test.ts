import { expect, it } from "vitest";
import { updaterMessage } from "@/lib/updater";

it("translates fixed native update words at render time, retaining raw diagnostics and exact English", () => {
  const state = { status: "handed-off", message: "The install did not finish: The install took too long.", messageKey: "native.update.installFailed", messageParams: { reason: "The install took too long.", timedOut: "true" } } as const;
  expect(updaterMessage(state)).toBe(state.message);
});
