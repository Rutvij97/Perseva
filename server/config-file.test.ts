// Copyright (c) 2026 the Perseva authors.
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { savedConfigOrKeptAside } from "./config-file.ts";

const dirs: string[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const folder = () => { const dir = mkdtempSync(join(tmpdir(), "perseva-config-")); dirs.push(dir); return dir; };

describe("the settings file a save adds to", () => {
  it("is what the file holds, and nothing where there is no file yet", () => {
    const dir = folder(), path = join(dir, "config.json");
    expect(savedConfigOrKeptAside(path)).toEqual({});
    writeFileSync(path, JSON.stringify({ language: "de", instances: { claude: { driver: "claudeAgent" } } }));
    expect(savedConfigOrKeptAside(path)).toEqual({ language: "de", instances: { claude: { driver: "claudeAgent" } } });
    expect(readdirSync(dir)).toEqual(["config.json"]);
  });

  it("keeps a file that does not parse beside the new one, so nothing typed into it is lost", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const dir = folder(), path = join(dir, "config.json");
    const broken = '{ "instances": { "claude": { "environment": { "ANTHROPIC_API_KEY": "sk-kept" } } }, }}';
    writeFileSync(path, broken);
    expect(savedConfigOrKeptAside(path)).toEqual({});
    const kept = readdirSync(dir).filter((name) => name.startsWith("config.json.unreadable-"));
    expect(kept).toHaveLength(1);
    expect(readFileSync(join(dir, kept[0]!), "utf8")).toBe(broken);
    writeFileSync(path, "[1, 2]");
    expect(savedConfigOrKeptAside(path)).toEqual({});
    writeFileSync(path, "  \n");
    expect(savedConfigOrKeptAside(path)).toEqual({});
    expect(readdirSync(dir).filter((name) => name.startsWith("config.json.unreadable-"))).toHaveLength(2);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("fails the save when the file is there and cannot be read", () => {
    const dir = folder(), path = join(dir, "config.json");
    writeFileSync(path, JSON.stringify({ language: "de" }));
    chmodSync(path, 0o000);
    expect(() => savedConfigOrKeptAside(path)).toThrow(/could not be read \(EACCES\), so nothing was saved/);
    chmodSync(path, 0o600);
  });
});
