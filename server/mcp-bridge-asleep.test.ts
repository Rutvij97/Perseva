import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { lazyLocalVm } from "./container-computer.ts";
import { asleepAnswer, createDriverRecorder, readSavedDriver, type SavedDriver } from "./mcp-bridge-asleep.ts";

const temporary: string[] = [];
afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});
function savedPath(): string {
  const directory = mkdtempSync(join(tmpdir(), "perseva-driver-saved-"));
  temporary.push(directory);
  return join(directory, "tools.json");
}

const tools = { tools: [{ name: "click", description: "Click", inputSchema: { type: "object" } }] };
const opened = { protocolVersion: "2025-06-18", capabilities: { tools: {}, resources: {} }, serverInfo: { name: "driver", version: "1" } };
const line = (frame: unknown) => JSON.stringify(frame);

describe("the driver's saved opening answers", () => {
  it("are saved once the driver has said both, and not before", () => {
    const path = savedPath();
    const recorder = createDriverRecorder(path);
    recorder.request(line({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }));
    recorder.response(line({ jsonrpc: "2.0", id: 1, result: opened }));
    expect(readSavedDriver(path)).toBeNull();
    recorder.request(line({ jsonrpc: "2.0", id: "b", method: "tools/list" }));
    recorder.response(line({ jsonrpc: "2.0", id: "b", result: tools }));
    expect(readSavedDriver(path)).toEqual({ initialize: { "2025-06-18": opened }, tools });
  });

  it("keep what another agent's protocol version was told", () => {
    const path = savedPath();
    writeFileSync(path, line({ initialize: { "2024-11-05": { ...opened, protocolVersion: "2024-11-05" } }, tools }));
    const recorder = createDriverRecorder(path);
    recorder.request(line({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }));
    recorder.response(line({ jsonrpc: "2.0", id: 1, result: opened }));
    recorder.request(line({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }));
    recorder.response(line({ jsonrpc: "2.0", id: 2, result: tools }));
    expect(Object.keys(readSavedDriver(path)!.initialize).sort()).toEqual(["2024-11-05", "2025-06-18"]);
  });

  it("never save half a tool list, an error, or an answer to a question nobody asked", () => {
    const path = savedPath();
    const recorder = createDriverRecorder(path);
    recorder.request(line({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }));
    recorder.response(line({ jsonrpc: "2.0", id: 1, result: opened }));
    recorder.request(line({ jsonrpc: "2.0", id: 2, method: "tools/list" }));
    recorder.response(line({ jsonrpc: "2.0", id: 2, result: { ...tools, nextCursor: "more" } }));
    recorder.request(line({ jsonrpc: "2.0", id: 3, method: "tools/list" }));
    recorder.response(line({ jsonrpc: "2.0", id: 3, error: { code: -32000, message: "no" } }));
    recorder.request(line({ jsonrpc: "2.0", id: 4, method: "tools/list", params: { cursor: "more" } }));
    recorder.response(line({ jsonrpc: "2.0", id: 4, result: tools }));
    recorder.response(line({ jsonrpc: "2.0", id: 9, result: tools }));
    expect(readSavedDriver(path)).toBeNull();
  });

  it("do not stop the bridge when they cannot be written", () => {
    const recorder = createDriverRecorder("/nowhere", () => { throw new Error("read-only"); });
    recorder.request(line({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }));
    recorder.response(line({ jsonrpc: "2.0", id: 1, result: opened }));
    recorder.request(line({ jsonrpc: "2.0", id: 2, method: "tools/list" }));
    expect(() => recorder.response(line({ jsonrpc: "2.0", id: 2, result: tools }))).not.toThrow();
  });

  it("are refused when the file is not what a bridge wrote", () => {
    const path = savedPath();
    for (const text of ["", "[]", line({ initialize: {}, tools }), line({ initialize: { v: opened }, tools: { tools: [] } }), line({ initialize: { v: 1 }, tools })]) {
      writeFileSync(path, text);
      expect(readSavedDriver(path), text).toBeNull();
    }
    expect(readFileSync(path, "utf8")).not.toBe("");
  });
});

describe("a bridge on a machine that is off", () => {
  const saved: SavedDriver = { initialize: { "2025-06-18": opened, "2024-11-05": { ...opened, protocolVersion: "2024-11-05" } }, tools };

  it("answers the opening with what the driver told this protocol version, offering tools only", () => {
    const params = { protocolVersion: "2024-11-05", clientInfo: { name: "agent" } };
    const answer = asleepAnswer(saved, line({ jsonrpc: "2.0", id: 7, method: "initialize", params }));
    expect(answer).toMatchObject({ initializeParams: params });
    expect(JSON.parse((answer as { reply: string }).reply)).toEqual({
      jsonrpc: "2.0", id: 7, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: opened.serverInfo },
    });
  });

  it("answers a version it never saw with one it did", () => {
    const answer = asleepAnswer(saved, line({ jsonrpc: "2.0", id: 7, method: "initialize", params: { protocolVersion: "2030-01-01" } }));
    expect(JSON.parse((answer as { reply: string }).reply).result.protocolVersion).toBe("2025-06-18");
  });

  it("lists the saved tools, wakes only for a tool call, and refuses what would need the machine", () => {
    expect(JSON.parse((asleepAnswer(saved, line({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as { reply: string }).reply)).toEqual({ jsonrpc: "2.0", id: 1, result: tools });
    expect(asleepAnswer(saved, line({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "click" } }))).toBe("wake");
    expect(asleepAnswer(saved, line({ jsonrpc: "2.0", method: "notifications/initialized" }))).toBe("drop");
    expect(asleepAnswer(saved, "not json")).toBe("drop");
    expect(JSON.parse((asleepAnswer(saved, line({ jsonrpc: "2.0", id: 3, method: "resources/list" })) as { reply: string }).reply)).toEqual({
      jsonrpc: "2.0", id: 3, error: { code: -32601, message: "Method not found" },
    });
  });
});

describe("what a turn mounts without claiming the Local VM", () => {
  const off = { runtime: "podman", daemonUp: true, image: true, container: "missing", create_supported: true, ready: false } as unknown as Parameters<typeof lazyLocalVm>[0] & object;

  it("is a ready machine as it runs", () => {
    expect(lazyLocalVm({ ...off, ready: true, container: "running", started_at: "2026-12-19T00:00:00Z" }, () => false)).toEqual({ runtime: "podman", machineStart: "2026-12-19T00:00:00Z" });
  });

  it("is a machine that is off, asleep, once its tools are known and it can be started without a person", () => {
    expect(lazyLocalVm(off, () => true)).toEqual({ runtime: "podman", asleep: true });
    expect(lazyLocalVm(off, () => false)).toBeNull();
    expect(lazyLocalVm({ ...off, image: false }, () => true)).toBeNull();
    expect(lazyLocalVm({ ...off, daemonUp: false }, () => true)).toBeNull();
    expect(lazyLocalVm({ ...off, runtime: null }, () => true)).toBeNull();
    expect(lazyLocalVm(null, () => true)).toBeNull();
  });
});
