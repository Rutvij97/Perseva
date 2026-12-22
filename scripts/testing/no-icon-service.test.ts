// Copyright (c) 2026 the Perseva authors.
import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

/** The interface once fetched each app's icon from a third party's icon service, which told that service, on every
 * launch, which apps this person has or looks at. An app shows its own logo or its initial. */
it("no page of the app asks a third party's icon service for an app's icon", () => {
  let found = "";
  try {
    found = execFileSync("git", ["grep", "-n", "-E", "s2/favicons|faviconV2|icons\\.duckduckgo\\.com|favicon\\.(io|im)|unavatar\\.io", "--", "src", "electron", "shared", ":!*.test.*"], { encoding: "utf8" });
  } catch (error) {
    // git grep exits 1 when it finds nothing, which is what is wanted.
    found = String((error as { stdout?: unknown }).stdout ?? "");
  }
  expect(found.trim()).toBe("");
});
