// Copyright (c) 2026 the Perseva authors.
// The product is named Perseva everywhere. The inherited names stay only where they are matched against the world outside
// this repository (upstream's web addresses, images and store pages), in the licence and notice files and copyright lines,
// and in the tool that has to name them. scripts/rename-identity.py holds the exact
// rules and renames whatever a merge from upstream brings back; this test runs its check.
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const python = spawnSync("python3", ["--version"]).status === 0;

(python ? it : it.skip)("no file carries one of the inherited product names outside what is protected", () => {
  let out = "";
  try {
    out = execFileSync("python3", ["scripts/rename-identity.py", "--check"], { cwd: ROOT, encoding: "utf8" });
  } catch (error) {
    out = String((error as { stdout?: unknown }).stdout ?? error);
  }
  expect(out.trim().split("\n").slice(-12).join("\n")).toBe("no old name remains outside what is protected");
}, 120_000);
