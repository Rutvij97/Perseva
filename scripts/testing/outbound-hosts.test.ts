// Copyright (c) 2026 the Perseva authors.
// The standing guard of the outbound audit: every source file that names one of upstream's
// hosts is listed here. A file that starts naming one fails this test, so a merge from upstream cannot quietly add a
// service this edition would then contact. The list may only shrink: when a mention goes, its line goes.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
// Upstream's name is spelled in two pieces so that this file is not itself a mention of it (scripts/testing/identity.test.ts).
// Spelled in pieces so the rename tool, which this test guards, never rewrites the word it searches for.
const UP = ["m", "aus", "bot"].join("");
const UPSTREAM_HOST = new RegExp(`open${UP}\\\\?\\.com|${UP}\\\\?\\.(page|cloud|si)\\b|posthog\\\\?\\.com|milind-soni|boat\\\\?\\.dev|ascii\\\\?\\.dev|producthunt\\\\?\\.com|omb-cloud-staging`);
const NOT_SHIPPED = /\.test\.|\/testing\/|\/test\/|node-test|electron\/vendor\/|goldens|fixtures|preview\.tsx$|gen-vectors|\/load\//;

const KNOWN: readonly string[] = [
  "cloudflare/control-plane/src/relay.ts",
  "companion/src/e2e/descriptor.ts",
  "companion/src/e2e/phone.ts",
  "electron/desktop-companion-client.mjs",
  "electron/relay-token.mjs",
  "server/boat-create-idempotency.ts",
  "server/boat-deletion.ts",
  "server/boat.ts",
  "server/browser-engine-release.ts",
  "server/cloud-computer-background.ts",
  "server/cloud-computer-files.ts",
  "server/composio.ts",
  "server/config.ts",
  "server/included-services.ts",
  "server/index.ts",
  "server/routes/config.ts",
  "server/webhooks.ts",
  "shared/credential-request.ts",
  "shared/pairing-link.ts",
  "src/components/keys/key-catalog.ts",
];

function mentions(): string[] {
  const out = execFileSync("git", ["ls-files", "server", "shared", "src", "electron", "companion", "core", "cloudflare", "relay"], { cwd: ROOT, encoding: "utf8" });
  return out.split("\n")
    .filter((file) => /\.(ts|tsx|mjs|cjs)$/.test(file) && !NOT_SHIPPED.test(file))
    .filter((file) => UPSTREAM_HOST.test(readFileSync(new URL(file, ROOT), "utf8")))
    .sort();
}

describe("upstream's hosts in this edition's source", () => {
  const found = mentions();

  it("appear in no file that is not already listed", () => {
    expect(found.filter((file) => !KNOWN.includes(file)), "a file may name one of these hosts only to refuse it or to match it; say which before listing it here").toEqual([]);
  });

  it("are listed only where they still appear", () => {
    expect(KNOWN.filter((file) => !found.includes(file))).toEqual([]);
  });

  it("are not named by the harness, which reaches nothing outside its ports", () => {
    expect(found.filter((file) => file.startsWith("core/") || file.startsWith("server/core-host/"))).toEqual([]);
  });

  it("no longer include an account service default", () => {
    expect(readFileSync(new URL("electron/companion-account-service.mjs", ROOT), "utf8")).toContain('export const DEFAULT_COMPANION_CONTROL_PLANE_URL = "";');
  });
});
