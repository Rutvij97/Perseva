// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { edition } from "./edition";
import { NOTICES } from "./notices";

describe("this edition", () => {
  it("has its own releases, so a phone app and updates, and no link to the project it was forked from", () => {
    expect(edition).toEqual({ phoneApp: true, updates: true, upstreamLinks: false });
  });

  it("keeps no hosted-Cloud, offer, sponsor, launch, mailing-list or release-notes notice at all", () => {
    expect([...NOTICES].sort()).toEqual(["grok-move-2026-11", "simple-mode-prompt", "two-places"]);
  });
});
