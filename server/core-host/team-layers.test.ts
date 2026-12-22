// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { MemorySource } from "../../core/memory/recall.ts";
import { layeredSources } from "./memory-sources.ts";
import { wireCoreHost } from "./wire.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const BOT = "sprout";
const source = (path: string, text: string): MemorySource => ({ id: path, title: path, text, updatedAt: 0 });

/** A team's bot with three conversations: Ana's own, Raj's own, and a room. Each person's conversation writes into that
 * person's layer and reads it before the team's; the room is the team's. */
function team(layers = true) {
  const dataDir = mkdtempSync(join(tmpdir(), "perseva-layers-"));
  dirs.push(dataDir);
  const memory = new Map<string, Map<string, string>>([
    [BOT, new Map([["memory/thing-northwind.md", "# Northwind\nkind: organisation\nsummary: The team's largest client.\n"]])],
    [`${BOT}~ana`, new Map()], [`${BOT}~raj`, new Map()],
  ]);
  const layerOf: Record<string, string> = { "t-ana": `${BOT}~ana`, "t-raj": `${BOT}~raj`, "t-team": BOT, "t-room": BOT };
  const written: string[] = [];
  let listener: (event: Record<string, unknown>) => void = () => {};
  const wired = wireCoreHost({
    dataDir,
    store: {
      bot: (id) => (id === BOT ? { id, name: "Sprout", color: "#123456", modelSelection: { instanceId: "claude-main", model: "claude-opus-5-5" } } : undefined),
      botByThread: (threadId) => (layerOf[threadId] ? { id: BOT } : null),
      messagesFor: () => [] as never, appendMessage: (threadId: string, message: object) => ({ id: "m1", threadId, ...message }) as never, patchMessage: () => {},
    },
    startTurn: async () => {}, canStart: () => true,
    caps: () => ({ install: { work: 1_000_000, background: 1_000 } }),
    memorySources: (id) => [...(memory.get(id) ?? new Map<string, string>())].map(([path, text]) => source(path, text)),
    writeMemory: (id, threadId, path, text) => { written.push(`${id} <- ${threadId} ${path}`); memory.get(id)!.set(path, text); },
    ...(layers ? { memoryLayer: (_botId: string, threadId: string) => layerOf[threadId]!, memoryLayers: (_botId: string, threadId: string) => (layerOf[threadId] === BOT ? [BOT] : [layerOf[threadId]!, BOT]) } : {}),
    conversation: (_botId, threadId) => (layerOf[threadId] ? { title: threadId, room: threadId === "t-room" } : undefined),
    clientRooms: { openRoom: () => "room", send: async () => {}, busy: () => false, engine: () => ({ confines: true, withholds: true, billing: "metered" as const }), anyEngine: () => false, linkBase: () => "http://127.0.0.1:9" },
    events: (handler) => { listener = handler as never; },
    ignored: () => false, routes: [], owner: () => true,
    questionWaitMs: () => 0, expireRequest: async () => "answered", say: () => {}, notice: () => {},
    applySoul: () => "applied", coreConfig: () => undefined, saveCoreConfig: () => {},
  });
  const emit = (event: Record<string, unknown>) => listener(event);
  /** What a turn in this conversation is given for a message, as its prompt. */
  const asks = (threadId: string, message: string, turnId: string): string => {
    emit({ type: "turn.started", threadId, turnId });
    const out = wired.prompt(BOT, threadId, { text: "", sections: [{ id: "persona", label: "Persona", text: "You are Sprout." }] } as never, message) as { text: string };
    emit({ type: "turn.completed", threadId, turnId, ok: true, stopReason: null });
    return out.text;
  };
  return { wired, memory, written, asks };
}

describe("several memories read as one", () => {
  it("gives a file two memories both hold once, as the first has it, and keeps the rest of each", () => {
    const read = (id: string) => (id === "mine" ? [source("a.md", "mine a"), source("b.md", "mine b")] : [source("a.md", "team a"), source("c.md", "team c")]);
    expect(layeredSources(read, ["mine", "team"]).map((one) => one.text)).toEqual(["mine a", "mine b", "team c"]);
    expect(layeredSources(read, ["team"]).map((one) => one.text)).toEqual(["team a", "team c"]);
  });
});

describe("a team's bot keeps each person's things in that person's own layer", () => {
  it("writes what a person tells it into their layer, never the team's, and the other person's turn does not see it", () => {
    const { wired, memory, written, asks } = team();
    const kept = wired.tool(BOT, "t-ana", "remember_thing", { name: "Kestrel Bank", kind: "organisation", summary: "Where Ana keeps her own account." });
    expect(kept.isError).toBeUndefined();
    expect(written).toEqual([`${BOT}~ana <- t-ana memory/thing-kestrel-bank.md`]);
    expect([...memory.get(BOT)!.keys()]).toEqual(["memory/thing-northwind.md"]);
    expect(asks("t-ana", "What do we know about Kestrel Bank?", "a1")).toContain("Where Ana keeps her own account.");
    const raj = asks("t-raj", "What do we know about Kestrel Bank?", "r1");
    expect(raj).not.toContain("Kestrel");
    expect(asks("t-team", "What do we know about Kestrel Bank?", "g1")).not.toContain("Kestrel");
  });

  it("gives a person's turn the team's things too, and what they add to one is kept as their own copy", () => {
    const { wired, memory, asks } = team();
    expect(asks("t-raj", "Tell me about Northwind.", "r1")).toContain("The team's largest client.");
    expect(wired.tool(BOT, "t-raj", "remember_thing", { name: "Northwind", relates: [{ how: "is handled for Raj by", to: "Priya Shah" }] }).isError).toBeUndefined();
    // The team's file is as it was; Raj's copy holds what the team knew and what he added.
    expect(memory.get(BOT)!.get("memory/thing-northwind.md")).toBe("# Northwind\nkind: organisation\nsummary: The team's largest client.\n");
    const own = memory.get(`${BOT}~raj`)!.get("memory/thing-northwind.md")!;
    expect(own).toContain("summary: The team's largest client.");
    expect(own).toContain("- is handled for Raj by [[Priya Shah]]");
    expect(asks("t-raj", "Who handles Northwind?", "r2")).toContain("Northwind is handled for Raj by Priya Shah");
    expect(asks("t-ana", "Who handles Northwind?", "a1")).not.toContain("Priya");
  });

  it("keeps the things a reading of a conversation found, and a learned skill's link, with the conversation they came from", () => {
    const { wired, written } = team();
    const count = wired.captureThings.keep(BOT, { things: [
      { name: "Ben Ortiz", kind: "person", evidence: "Ben Ortiz signs for me", from: 1 },
      { name: "Lena Fox", kind: "person", evidence: "Lena Fox is my accountant", from: 2 },
    ] }, [{ from: 1, threadId: "t-ana", person: "Ben Ortiz signs for me." }, { from: 2, threadId: "t-raj", person: "Lena Fox is my accountant." }]);
    expect(count).toBe(2);
    expect(written).toEqual([`${BOT}~ana <- t-ana memory/thing-ben-ortiz.md`, `${BOT}~raj <- t-raj memory/thing-lena-fox.md`]);
    written.length = 0;
    expect(wired.linkSkill(BOT, "t-raj", "invoice-northwind", "Send the invoice to Northwind and copy Lena Fox.")).toBe(2);
    expect(written).toEqual([`${BOT}~raj <- t-raj memory/thing-lena-fox.md`, `${BOT}~raj <- t-raj memory/thing-northwind.md`]);
  });

  it("is the bot's own memory for every conversation where there is no team", () => {
    const { wired, written, asks } = team(false);
    wired.tool(BOT, "t-ana", "remember_thing", { name: "Kestrel Bank", kind: "organisation", summary: "A bank." });
    expect(written).toEqual([`${BOT} <- t-ana memory/thing-kestrel-bank.md`]);
    expect(asks("t-raj", "What is Kestrel Bank?", "r1")).toContain("A bank.");
  });
});
