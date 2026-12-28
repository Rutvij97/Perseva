import { expect, it } from "vitest";

import { en } from "./index";

it("words the unreadable-credential-store notice for any device, never calling it a Mac", () => {
  expect(en["connectors.stale"]).toBeTruthy();
  expect(en["connectors.stale"]).not.toMatch(/Mac/);
});
