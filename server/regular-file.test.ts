// Copyright (c) 2026 the Perseva authors.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { projectMcpServers } from "./drivers/claude-project-mcp.ts";
import { readRegularFile, RegularFileError } from "./regular-file.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const folder = () => { const dir = mkdtempSync(join(tmpdir(), "perseva-regular-")); dirs.push(dir); return dir; };

describe("a file a bot can write, read by the server", () => {
  it("is read when it is an ordinary file within the size asked for", () => {
    const dir = folder();
    writeFileSync(join(dir, "a.txt"), "hello");
    expect(readRegularFile(join(dir, "a.txt"), 5)).toBe("hello");
    expect(() => readRegularFile(join(dir, "a.txt"), 4)).toThrow(RegularFileError);
    expect(() => readRegularFile(join(dir, "missing.txt"), 4)).toThrow(/ENOENT/);
  });

  it.skipIf(process.platform === "win32")("is refused, without waiting, when a pipe, a folder or a link stands in its place", () => {
    const dir = folder();
    execFileSync("mkfifo", [join(dir, "pipe")]);
    writeFileSync(join(dir, "real.txt"), "x");
    symlinkSync(join(dir, "real.txt"), join(dir, "link"));
    const started = Date.now();
    expect(() => readRegularFile(join(dir, "pipe"), 100)).toThrow(RegularFileError);
    expect(() => readRegularFile(dir, 100)).toThrow();
    expect(() => readRegularFile(join(dir, "link"), 100)).toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe("a file read for one folder", () => {
  it("is read inside that folder, and refused when a folder on its way is a link out of it", () => {
    const mine = folder(), theirs = folder();
    mkdirSync(join(mine, "memory"));
    writeFileSync(join(mine, "memory", "notes.md"), "mine");
    writeFileSync(join(theirs, "notes.md"), "theirs");
    expect(readRegularFile(join(mine, "memory", "notes.md"), 100, mine)).toBe("mine");
    rmSync(join(mine, "memory"), { recursive: true });
    symlinkSync(theirs, join(mine, "memory"));
    expect(() => readRegularFile(join(mine, "memory", "notes.md"), 100, mine)).toThrow(RegularFileError);
    expect(readRegularFile(join(mine, "memory", "notes.md"), 100)).toBe("theirs");
  });
});

describe("a project's .mcp.json", () => {
  it("gives its servers, and nothing when it is malformed, too large, or not an ordinary file", () => {
    const dir = folder();
    expect(projectMcpServers(dir)).toEqual({});
    writeFileSync(join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { docs: { command: "docs-mcp" }, bad: "nope" } }));
    expect(projectMcpServers(dir)).toEqual({ docs: { command: "docs-mcp" } });
    writeFileSync(join(dir, ".mcp.json"), "{ not json");
    expect(projectMcpServers(dir)).toEqual({});
    writeFileSync(join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { big: { command: "x".repeat(1024 * 1024) } } }));
    expect(projectMcpServers(dir)).toEqual({});
  });

  it.skipIf(process.platform === "win32")("does not hold the server up when a pipe is left where it should be", () => {
    const dir = folder();
    execFileSync("mkfifo", [join(dir, ".mcp.json")]);
    const started = Date.now();
    expect(projectMcpServers(dir)).toEqual({});
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
