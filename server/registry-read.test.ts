import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readRegistryList, RegistryUnreadableError } from "./registry-read.ts";

describe("readRegistryList", () => {
  let dir = "";
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "registry-read-")); vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

  it("reads a list and says what it read", () => {
    const file = join(dir, "bots.json");
    writeFileSync(file, '[{"id":"a"}]');
    expect(readRegistryList(file)).toEqual({ list: [{ id: "a" }], text: '[{"id":"a"}]' });
  });

  it("treats a missing file as empty without leaving anything behind", () => {
    expect(readRegistryList(join(dir, "bots.json"))).toEqual({ list: [] });
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each([["torn", '[{"id":"a"'], ["not a list", '{"bots":[]}']])("keeps the bytes of a %s file beside it", (_name, bytes) => {
    const file = join(dir, "bots.json");
    writeFileSync(file, bytes);
    expect(readRegistryList(file, () => 42)).toEqual({ list: [], unreadable: true });
    expect(readFileSync(join(dir, "bots.json.unreadable-42"), "utf8")).toBe(bytes);
  });

  it("drops an entry that is not a record, so no reader meets a null", () => {
    const file = join(dir, "bots.json");
    writeFileSync(file, '[{"id":"a"},null,3,["x"],{"id":"b"}]');
    expect(readRegistryList(file).list).toEqual([{ id: "a" }, { id: "b" }]);
  });

  it("refuses a file that is there but cannot be opened, and leaves it as it was", () => {
    const file = join(dir, "bots.json");
    mkdirSync(file);
    expect(() => readRegistryList(file)).toThrow(RegistryUnreadableError);
    expect(readdirSync(dir)).toEqual(["bots.json"]);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("refuses a file it has no permission to read", () => {
    const file = join(dir, "bots.json");
    writeFileSync(file, '[{"id":"a"}]');
    chmodSync(file, 0o000);
    expect(() => readRegistryList(file)).toThrow(/could not be read \(EACCES\)/);
    chmodSync(file, 0o600);
    expect(readFileSync(file, "utf8")).toBe('[{"id":"a"}]');
  });
});
