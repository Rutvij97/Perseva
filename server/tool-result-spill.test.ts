import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";
import { spillToolResult } from "./tool-result-spill.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) removeTempDir(dir); });

describe("spillToolResult", () => {
  it("keeps a result whole in one private file per key, and cuts one past the limit", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "spill-")), "thread");
    dirs.push(join(dir, ".."));
    expect(spillToolResult(dir, "t:turn:tool-1", "all of it", 100)).toBe(true);
    expect(spillToolResult(dir, "t:turn:tool-1", "all of it, again", 100)).toBe(true);
    expect(spillToolResult(dir, "t:turn:tool-2", "x".repeat(150), 100)).toBe(false);

    const files = readdirSync(dir).sort((a, b) => statSync(join(dir, a)).size - statSync(join(dir, b)).size);
    expect(files).toHaveLength(2);
    expect(readFileSync(join(dir, files[0]), "utf8")).toBe("all of it, again");
    expect(readFileSync(join(dir, files[1]), "utf8")).toBe(`${"x".repeat(100)}\n[… 50 more characters omitted]`);
    if (process.platform !== "win32") for (const file of files) expect(statSync(join(dir, file)).mode & 0o777).toBe(0o600);
  });
});
