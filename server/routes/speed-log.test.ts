// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { plainFields, SPEED_LOG_MAX_BYTES, speedLogRoutes } from "./speed-log.ts";
import { PASS } from "./table.ts";

const call = async (dir: string, body: unknown, path = "/api/speed-log", method = "POST") => {
  const json = vi.fn();
  const out = await speedLogRoutes(dir, () => 1000)({ req: {}, res: {}, path, method, json, readBody: async () => body } as never);
  return { out, answer: json.mock.calls[0]?.[2] };
};

describe("the speed log", () => {
  it("keeps timings and plain words, and nothing that could be a message", () => {
    expect(plainFields({ k: "input", type: "pointerdown", ms: 412.345, note: "Hi Ana, the contract is attached and signed!", nested: { a: 1 }, big: "x".repeat(81), bad: Number.NaN }))
      .toEqual({ k: "input", type: "pointerdown", ms: 412.3 });
    expect(plainFields({ k: "stall", ms: 60, Hunter: 2, cores: 8 })).toEqual({ k: "stall", ms: 60, cores: 8 });
    expect(plainFields("text")).toEqual({});
  });

  it("keeps no short word either unless it is one the page sends, and reduces a path again itself", () => {
    expect(plainFields({ k: "request", path: "/api/mcp/servers/acme-corp/test", ms: 900, client: "Acme", label: "Ana", type: "Harbor Supply" }))
      .toEqual({ k: "request", path: "/api/mcp/servers/:name/test", ms: 900 });
    expect(plainFields({ k: "note", path: "https://elsewhere.example/api/x", ua: "Android 15 Chrome/131", who: "Ana" })).toEqual({ ua: "Android 15 Chrome/131" });
  });

  it("keeps no name a person chose, even one spelled like a route's own word, and no word of its own choosing in any field", () => {
    expect(plainFields({ k: "request", path: "/api/work-projects/abc/files/memory" }).path).toBe("/api/work-projects/:name/files/:name");
    expect(plainFields({ k: "request", path: "/api/skills/inbox/read" }).path).toBe("/api/skills/:name/read");
    expect(plainFields({ k: "input", type: "click" }).type).toBe("click");
    expect(plainFields({ k: "input", type: "acmecorp" }).type).toBe("other");
    expect(plainFields({ ua: "Android 15 Chrome/140" }).ua).toBe("Android 15 Chrome/140");
    expect(plainFields({ ua: "Acme Corp" }).ua).toBeUndefined();
    // A key that only an object's own machinery has is no field of the log.
    expect(plainFields({ constructor: "x", toString: "y" })).toEqual({});
  });

  it("appends what a phone measured as one line, and passes on anything else", async () => {
    const dir = mkdtempSync(join(tmpdir(), "speed-log-"));
    expect((await call(dir, {}, "/api/other")).out).toBe(PASS);
    expect((await call(dir, { rows: [] })).answer).toEqual({ kept: 0 });
    expect((await call(dir, { device: { cores: 8, ua: "Android 15" }, rows: [{ k: "stall", ms: 230 }, { text: "a whole sentence, with commas, that is someone's words" }, { k: "request", path: "/api/bots", ms: 900, bytes: 1154531 }] })).answer).toEqual({ kept: 2 });
    expect(readFileSync(join(dir, "speed-log.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      { at: 1000, device: { cores: 8, ua: "Android 15" }, rows: [{ k: "stall", ms: 230 }, { k: "request", path: "/api/bots", ms: 900, bytes: 1154531 }] },
    ]);
  });

  it("starts a new file once the log is full, keeping the one before", async () => {
    const dir = mkdtempSync(join(tmpdir(), "speed-log-"));
    writeFileSync(join(dir, "speed-log.jsonl"), "x".repeat(SPEED_LOG_MAX_BYTES + 1));
    await call(dir, { rows: [{ k: "stall", ms: 60 }] });
    expect(readFileSync(join(dir, "speed-log.jsonl"), "utf8").trim().split("\n")).toHaveLength(1);
    expect(readFileSync(join(dir, "speed-log.jsonl.1"), "utf8")).toHaveLength(SPEED_LOG_MAX_BYTES + 1);
  });
});
