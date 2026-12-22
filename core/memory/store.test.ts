// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { memoryFs } from "../testing/memory-ports.ts";
import { addNote } from "./short-term.ts";
import { openShortTermStore } from "./store.ts";

describe("the short-term store", () => {
  it("starts empty, and reads back what was saved after a restart", () => {
    const fs = memoryFs();
    const store = openShortTermStore(fs, "conversations");
    expect(store.get("c1", 5)).toEqual({ conversationId: "c1", turn: 0, decisions: [], updatedAt: 5 });
    const noted = addNote(store.get("c1", 5), "decision", "Use the Work account", 6);
    if (!noted.ok) throw new Error(noted.message);
    store.save(noted.memory);
    expect(openShortTermStore(fs, "conversations").get("c1", 9).decisions.map((note) => note.text)).toEqual(["Use the Work account"]);
    expect([...fs.files.keys()]).toEqual(["conversations/c1/short-term.json"]);
  });

  it("keeps conversations apart", () => {
    const store = openShortTermStore(memoryFs(), "conversations");
    const noted = addNote(store.get("c1", 1), "state", "Half done", 2);
    if (!noted.ok) throw new Error(noted.message);
    store.save(noted.memory);
    expect(store.get("c2", 3).state).toBeUndefined();
  });

  it("treats a damaged file, or one that names another conversation, as empty rather than failing a turn", () => {
    const fs = memoryFs();
    fs.files.set("conversations/c1/short-term.json", "{ not json");
    fs.files.set("conversations/c2/short-term.json", JSON.stringify({ version: 1, memory: { conversationId: "c9", turn: 4, decisions: [], updatedAt: 1 } }));
    const store = openShortTermStore(fs, "conversations");
    expect(store.get("c1", 7).decisions).toEqual([]);
    expect(store.get("c2", 7)).toMatchObject({ conversationId: "c2", turn: 0 });
  });

  it("appends notes that left the set to the archive, one per line, and writes nothing for none", () => {
    const fs = memoryFs();
    const store = openShortTermStore(fs, "conversations");
    store.archive("c1", [], "decision");
    expect(fs.files.size).toBe(0);
    store.archive("c1", [{ text: "Use the Work account", turn: 1, at: 2 }], "decision");
    store.archive("c1", [{ text: "Half done", turn: 3, at: 4 }], "state");
    expect(fs.files.get("conversations/c1/notes-archive.ndjson")!.trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      { kind: "decision", text: "Use the Work account", turn: 1, at: 2 },
      { kind: "state", text: "Half done", turn: 3, at: 4 },
    ]);
  });

  it("refuses a conversation id that could leave its folder", () => {
    const store = openShortTermStore(memoryFs(), "/m");
    for (const id of ["../x", "a/b", "", "a b", "x".repeat(129)]) expect(() => store.get(id, 1), JSON.stringify(id)).toThrow("not a conversation id");
    expect(store.get("thread-1_A", 1).conversationId).toBe("thread-1_A");
  });
});
