// Copyright (c) 2026 the Perseva authors.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CORE = dirname(fileURLToPath(import.meta.url));
const MAX_LINES = 400;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".ts") ? [path] : [];
  });
}

const all = files(CORE);
const sources = all.filter((path) => !path.endsWith(".test.ts"));
const FROM = /^(?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?|\w+)(?:\s*,\s*\{[^}]*\})?\s+from\s+["']([^"']+)["']/gm;
const BARE = /^import\s+["']([^"']+)["']/gm;
const imports = (text: string) => [...text.matchAll(FROM), ...text.matchAll(BARE)].map((match) => match[1]!);

describe("the harness boundary", () => {
  it("has files to check, and reads their imports", () => {
    expect(sources.length).toBeGreaterThan(5);
    expect(imports('import { a,\n  b } from "./x.ts";\nexport type { C } from "../y.ts";\nimport "node:fs";\nexport function f() { return "from"; }')).toEqual(["./x.ts", "../y.ts", "node:fs"]);
  });

  it("imports nothing from outside core, and no engine or network module", () => {
    const offenders: string[] = [];
    for (const path of all) {
      for (const target of imports(readFileSync(path, "utf8"))) {
        const inTest = path.endsWith(".test.ts") || path.includes(`${join("core", "testing")}`);
        if (target.startsWith(".")) {
          if (relative(CORE, resolve(dirname(path), target)).startsWith("..")) offenders.push(`${relative(CORE, path)} -> ${target}`);
        } else if (!(inTest && (target === "vitest" || target.startsWith("node:")))) {
          offenders.push(`${relative(CORE, path)} -> ${target}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps every source file small", () => {
    const long = sources.map((path) => [relative(CORE, path), readFileSync(path, "utf8").split("\n").length] as const).filter(([, lines]) => lines > MAX_LINES);
    expect(long).toEqual([]);
  });

  it("carries our copyright line on every file", () => {
    const missing = all.filter((path) => !readFileSync(path, "utf8").startsWith("// Copyright (c) 2026 the Perseva authors.")).map((path) => relative(CORE, path));
    expect(missing).toEqual([]);
  });

  it("has a test beside every source module with logic", () => {
    const untested = sources
      .filter((path) => !path.includes(`${join("core", "testing")}`) && !path.endsWith("ports.ts"))
      .filter((path) => !all.includes(path.replace(/\.ts$/, ".test.ts")))
      .map((path) => relative(CORE, path));
    expect(untested).toEqual([]);
  });
});
