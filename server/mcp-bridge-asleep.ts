// A machine that is off cannot list its own tools, and starting it only to list them made every turn wait for a desktop
// most turns never touch. A bridge that reaches the driver saves its opening answers; a bridge mounted on a stopped
// machine answers the agent's opening questions from them and starts its child at the agent's first tool call.
import { readFileSync } from "node:fs";
import { writeFileAtomic } from "./atomic.ts";

type Result = Record<string, unknown>;

export interface SavedDriver {
  /** The driver's answer to `initialize`, by the protocol version the agent asked for. */
  initialize: Record<string, Result>;
  tools: Result;
}

function isObject(value: unknown): value is Result {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readSavedDriver(path: string): SavedDriver | null {
  try {
    const saved: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isObject(saved) || !isObject(saved.initialize) || !isObject(saved.tools)) return null;
    const answers = Object.values(saved.initialize);
    if (answers.length === 0 || !answers.every(isObject) || !Array.isArray(saved.tools.tools) || saved.tools.tools.length === 0) return null;
    return { initialize: saved.initialize as Record<string, Result>, tools: saved.tools };
  } catch {
    return null;
  }
}

function frameOf(line: string): Result | null {
  try {
    const frame: unknown = JSON.parse(line);
    return isObject(frame) ? frame : null;
  } catch {
    return null;
  }
}

/** Watches one bridge's traffic and saves the driver's opening answers, adding to what earlier bridges saved. */
export function createDriverRecorder(path: string, write: (path: string, text: string) => void = writeFileAtomic) {
  const asked = new Map<string, { kind: "initialize"; version: string } | { kind: "tools" }>();
  const seen: { initialize: Record<string, Result>; tools?: Result } = { initialize: {} };
  let written = "";
  return {
    request(line: string): void {
      if (!line.includes('"initialize"') && !line.includes('"tools/list"')) return;
      const frame = frameOf(line);
      if (!frame || frame.id === undefined || frame.id === null) return;
      const params = isObject(frame.params) ? frame.params : {};
      if (frame.method === "initialize" && typeof params.protocolVersion === "string") {
        asked.set(JSON.stringify(frame.id), { kind: "initialize", version: params.protocolVersion });
      } else if (frame.method === "tools/list" && params.cursor === undefined) {
        asked.set(JSON.stringify(frame.id), { kind: "tools" });
      }
    },
    response(line: string): void {
      if (asked.size === 0) return;
      const frame = frameOf(line);
      const key = JSON.stringify(frame?.id);
      const question = asked.get(key);
      if (!frame || !question) return;
      asked.delete(key);
      const result = frame.result;
      if (!isObject(result)) return;
      if (question.kind === "initialize") seen.initialize[question.version] = result;
      // A list that comes in pages is not saved: half a tool list would hide the rest for good.
      else if (Array.isArray(result.tools) && result.tools.length > 0 && !result.nextCursor) seen.tools = result;
      if (!seen.tools || Object.keys(seen.initialize).length === 0) return;
      const text = JSON.stringify({ initialize: { ...readSavedDriver(path)?.initialize, ...seen.initialize }, tools: seen.tools });
      if (text === written) return;
      written = text;
      try {
        write(path, text);
      } catch {
        // Nothing saved: the next turn starts the machine at once, as it did before.
      }
    },
  };
}

/** What a sleeping bridge does with one frame from the agent: answers it itself, drops it, or wakes the child for it. */
export function asleepAnswer(saved: SavedDriver, line: string): { reply: string; initializeParams?: unknown } | "drop" | "wake" {
  const frame = frameOf(line);
  if (!frame) return "drop";
  if (frame.method === "tools/call") return "wake";
  if (frame.id === undefined || frame.id === null) return "drop";
  const reply = (body: Result) => JSON.stringify({ jsonrpc: "2.0", id: frame.id, ...body });
  if (frame.method === "tools/list") return { reply: reply({ result: saved.tools }) };
  if (frame.method !== "initialize") return { reply: reply({ error: { code: -32601, message: "Method not found" } }) };
  const asked = isObject(frame.params) && typeof frame.params.protocolVersion === "string" ? frame.params.protocolVersion : "";
  const answer = saved.initialize[asked] ?? Object.values(saved.initialize)[0]!;
  // Tools only: anything else the driver offers would have the agent ask a machine that is off.
  return { reply: reply({ result: { ...answer, capabilities: { tools: {} } } }), initializeParams: frame.params };
}
