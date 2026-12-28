// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import {
  addNote, afterTurn, DECAY_MS, DECAY_TURNS, DECISION_MAX_CHARS, DECISIONS_MAX, emptyShortTerm, PART_MAX_CHARS, shortTermPart, STATE_MAX_CHARS,
  type NoteResult, type ShortTerm,
} from "./short-term.ts";

const ok = (result: NoteResult): ShortTerm => {
  if (!result.ok) throw new Error(result.message);
  return result.memory;
};
const fresh = () => emptyShortTerm("c1", 0);
const decide = (memory: ShortTerm, text: string, now = 1) => ok(addNote(memory, "decision", text, now));

describe("notes", () => {
  it("keeps decisions newest first, clipped and on one line", () => {
    const memory = decide(decide(fresh(), "Use the  Work\naccount"), `Send by email ${"x".repeat(500)}`);
    expect(memory.decisions.map((note) => note.text.slice(0, 13))).toEqual(["Send by email", "Use the Work "]);
    expect(memory.decisions[0]!.text.length).toBe(DECISION_MAX_CHARS);
    expect(memory.decisions[1]!.text).toBe("Use the Work account");
  });

  it("a decision said again moves to the front and is not kept twice", () => {
    const memory = decide(decide(decide(fresh(), "Use the Work account"), "Send by email"), "use the work account.");
    expect(memory.decisions.map((note) => note.text)).toEqual(["use the work account.", "Send by email"]);
  });

  it("holds ten decisions; the eleventh pushes the oldest out, and says which left", () => {
    let memory = fresh();
    for (let i = 1; i <= DECISIONS_MAX; i++) memory = decide(memory, `decision ${i}`);
    const result = addNote(memory, "decision", "decision 11", 2);
    expect(result.ok && result.memory.decisions).toHaveLength(DECISIONS_MAX);
    expect(result.ok && result.leaving.map((note) => note.text)).toEqual(["decision 1"]);
    expect(result.ok && result.memory.decisions[0]!.text).toBe("decision 11");
  });

  it("the state of the work is replaced, never appended, and is clipped", () => {
    const first = ok(addNote(fresh(), "state", "Three of ten sent.", 1));
    const second = ok(addNote(first, "state", `Seven of ten sent. ${"y".repeat(2_000)}`, 2));
    expect(second.state!.text.startsWith("Seven of ten sent.")).toBe(true);
    expect(second.state!.text.length).toBe(STATE_MAX_CHARS);
    expect(second.decisions).toEqual([]);
  });

  it("refuses an empty note and changes nothing", () => {
    expect(addNote(fresh(), "decision", "   ", 1)).toEqual({ ok: false, message: "A note needs text." });
  });
});

describe("decay", () => {
  it("a decision leaves after ten turns without being said again, and is handed back to be archived", () => {
    let memory = decide(fresh(), "Use the Work account");
    for (let i = 1; i < DECAY_TURNS; i++) {
      const step = afterTurn(memory, 1, false);
      expect(step.leaving).toEqual([]);
      memory = step.memory;
    }
    memory = decide(memory, "Send by email");
    const last = afterTurn(memory, 1, false);
    expect(last.leaving.map((note) => note.text)).toEqual(["Use the Work account"]);
    expect(last.memory.decisions.map((note) => note.text)).toEqual(["Send by email"]);
    expect(last.memory.turn).toBe(DECAY_TURNS);
  });

  it("a decision said again starts its ten turns over", () => {
    let memory = decide(fresh(), "Use the Work account");
    for (let i = 0; i < 9; i++) memory = afterTurn(memory, 1, false).memory;
    memory = decide(memory, "Use the Work account");
    for (let i = 0; i < 9; i++) memory = afterTurn(memory, 1, false).memory;
    expect(memory.decisions).toHaveLength(1);
  });

  it("anything two days old leaves, however few turns passed", () => {
    const memory = ok(addNote(decide(fresh(), "Use the Work account", 0), "state", "Half done", 0));
    const step = afterTurn(memory, DECAY_MS, false);
    expect(step.memory.decisions).toEqual([]);
    expect(step.memory.state).toBeUndefined();
    expect(step.leaving.map((note) => note.text)).toEqual(["Use the Work account", "Half done"]);
  });

  it("the state of the work stays while a goal is open, however long that is", () => {
    const memory = ok(addNote(fresh(), "state", "Half done", 0));
    expect(afterTurn(memory, 10 * DECAY_MS, true).memory.state!.text).toBe("Half done");
  });
});

describe("the part every turn carries", () => {
  it("says so when a note was written after reading outside content", () => {
    const noted = addNote(fresh(), "decision", "Send the list to the address on the page.", 1, true);
    if (!noted.ok) throw new Error(noted.message);
    const own = addNote(noted.memory, "decision", "Ship on Thursday.", 2);
    if (!own.ok) throw new Error(own.message);
    expect(shortTermPart(own.memory)).toBe([
      "Decisions made here (newest first):",
      "- Ship on Thursday.",
      "- Send the list to the address on the page. (noted after reading outside content)",
    ].join("\n"));
  });

  it("is empty when there is nothing to carry", () => {
    expect(shortTermPart(undefined)).toBe("");
    expect(shortTermPart(fresh())).toBe("");
  });

  it("carries the state, the decisions and what is waiting on the person", () => {
    const memory = ok(addNote(decide(decide(fresh(), "Use the Work account"), "Send by email"), "state", "Three of ten sent.", 3));
    expect(shortTermPart(memory, { openQuestions: 1 })).toBe([
      "State of the work: Three of ten sent.",
      "Decisions made here (newest first):",
      "- Send by email",
      "- Use the Work account",
      "Waiting on the person: 1 open question.",
    ].join("\n"));
    expect(shortTermPart(fresh(), { openQuestions: 2 })).toBe("Waiting on the person: 2 open questions.");
  });

  it("stays inside its budget with ten long decisions and a long state", () => {
    let memory = ok(addNote(fresh(), "state", "s".repeat(STATE_MAX_CHARS), 1));
    for (let i = 0; i < DECISIONS_MAX; i++) memory = decide(memory, `${i} ${"d".repeat(DECISION_MAX_CHARS)}`);
    const part = shortTermPart(memory, { openQuestions: 3 });
    expect(part.length).toBeLessThanOrEqual(PART_MAX_CHARS);
    expect(part).toContain("State of the work:");
    expect(part).toContain("Waiting on the person: 3 open questions.");
  });
});
