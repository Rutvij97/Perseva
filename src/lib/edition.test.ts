// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { edition } from "./edition";
import { NOTICES } from "./notices";

describe("this edition", () => {
  it("has no phone app, update channel or link to the project it was forked from unless a test says otherwise", () => {
    expect(edition).toEqual({ phoneApp: false, updates: false, upstreamLinks: false });
  });

  it("keeps no hosted-Cloud, offer, sponsor, launch, mailing-list or release-notes notice at all", () => {
    expect([...NOTICES].sort()).toEqual(["grok-move-2026-11", "phone-app-update", "simple-mode-prompt", "two-places"]);
  });
});
