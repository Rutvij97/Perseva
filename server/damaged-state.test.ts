import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepDamagedState } from "./damaged-state.ts";
import { ThreadStarters } from "./thread-starters.ts";

describe("a state file that cannot be used", () => {
  let dir = "";
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "damaged-state-")); vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

  it("is copied beside itself once, and a missing file is simply missing", () => {
    expect(keepDamagedState(join(dir, "none.json"))).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
    const file = join(dir, "waits.json");
    writeFileSync(file, '{"waits":[');
    expect(keepDamagedState(file)).toBe(true);
    writeFileSync(file, "later");
    expect(keepDamagedState(file)).toBe(true);
    expect(readFileSync(`${file}.unreadable`, "utf8")).toBe('{"waits":[');
  });

  it("who started a conversation is then not known, never nobody: only that person or an admin answers its cards", () => {
    const missing = new ThreadStarters(join(dir, "missing.json"));
    expect(missing.forgotSome()).toBe(false);
    const file = join(dir, "thread-starters.json");
    writeFileSync(file, '{"t1":"p_');
    const damaged = new ThreadStarters(file);
    expect(damaged.get("t1")).toBeUndefined();
    expect(damaged.forgotSome()).toBe(true);
    expect(readFileSync(`${file}.unreadable`, "utf8")).toBe('{"t1":"p_');
    writeFileSync(file, "[]");
    expect(new ThreadStarters(file).forgotSome(), "a list is not this file's shape").toBe(true);
  });
});
