// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { DECISIONS_MAX } from "../memory/short-term.ts";
import { openShortTermStore } from "../memory/store.ts";
import { memoryFs } from "../testing/memory-ports.ts";
import { NOTE_TOOL, runNoteTool } from "./note.ts";

const context = (fs = memoryFs()) => ({ fs, ctx: { store: openShortTermStore(fs, "conversations"), conversationId: "c1", now: 10 } });

describe("the note tool", () => {
  it("is one small definition", () => {
    expect(NOTE_TOOL.name).toBe("note");
    expect(NOTE_TOOL.description.length).toBeLessThan(170);
  });

  it("keeps a decision and says how many are in view", () => {
    const { ctx } = context();
    expect(runNoteTool({ kind: "decision", text: "Use the Work account" }, ctx)).toEqual({ text: "Kept. Decisions in view: 1." });
    expect(ctx.store.get("c1", 11).decisions[0]!.text).toBe("Use the Work account");
  });

  it("replaces the state of the work", () => {
    const { ctx } = context();
    runNoteTool({ kind: "state", text: "Three of ten sent." }, ctx);
    expect(runNoteTool({ kind: "state", text: "Seven of ten sent." }, ctx)).toEqual({ text: "Kept as the state of the work." });
    expect(ctx.store.get("c1", 11).state!.text).toBe("Seven of ten sent.");
  });

  it("archives the decision an eleventh pushes out", () => {
    const { fs, ctx } = context();
    for (let i = 1; i <= DECISIONS_MAX + 1; i++) runNoteTool({ kind: "decision", text: `decision ${i}` }, ctx);
    expect(fs.files.get("conversations/c1/notes-archive.ndjson")).toContain('"text":"decision 1"');
    expect(ctx.store.get("c1", 11).decisions).toHaveLength(DECISIONS_MAX);
  });

  it("refuses malformed input with words that say what to send, and keeps nothing", () => {
    const { ctx } = context();
    for (const bad of [{}, { kind: "idea", text: "x" }, { kind: "decision" }, { kind: "decision", text: 4 }, "text", null]) {
      expect(runNoteTool(bad, ctx)).toMatchObject({ isError: true });
    }
    expect(runNoteTool({ kind: "decision", text: "  " }, ctx)).toEqual({ text: "A note needs text.", isError: true });
    expect(ctx.store.get("c1", 11).decisions).toEqual([]);
  });
});
