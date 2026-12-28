import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  deletePromptSplitReceipt,
  promptHalves,
  promptSplitFingerprints,
  readPromptSplitReceipt,
  splitSessionPrompt,
  volatileContextNote,
  withContextNote,
  volatileNoteBlocks,
  volatileUpdate,
  volatileUpdateNote,
  writePromptSplitReceipt,
  CHANGED_SECTIONS_NOTE_PREFIX,
  GONE_SECTIONS_LEAD,
} from "./prompt-split.ts";
import type { PromptSplitReceipt } from "./prompt-split.ts";

describe("promptHalves", () => {
  it("reads the split only when a turn carries both halves", () => {
    expect(promptHalves({ system: "all", systemStable: "keep", systemVolatile: "swap" })).toEqual({
      stable: "keep",
      volatile: "swap",
    });
    expect(promptHalves({ system: "all" })).toEqual({ stable: null, volatile: "" });
    expect(promptHalves({ system: "all", systemStable: "keep" })).toEqual({ stable: null, volatile: "" });
    expect(promptHalves({ system: "all", systemVolatile: "swap" })).toEqual({ stable: null, volatile: "" });
  });
});

describe("volatileContextNote", () => {
  it("labels the current copy, announces a clearing, and stays quiet for never-set halves", () => {
    expect(volatileContextNote("Memory: likes quiet hours.", false))
      .toBe("Context from Perseva updated since this conversation started; it replaces any earlier copy:\n\nMemory: likes quiet hours.");
    expect(volatileContextNote("  ", true)).toContain("have been cleared");
    expect(volatileContextNote("", false)).toBe("");
  });
});

describe("withContextNote", () => {
  it("prepends the note, keeps bare text bare, and passes through empty notes", () => {
    expect(withContextNote("note", "text")).toBe("note\n\ntext");
    expect(withContextNote("note", "")).toBe("note");
    expect(withContextNote("", "text")).toBe("text");
  });
});

describe("prompt-split receipts", () => {
  it("round-trips the halves a native session last carried", () => {
    const scope = "test-driver";
    const key = randomUUID();
    expect(readPromptSplitReceipt(scope, key)).toBeNull();
    const receipt = promptSplitFingerprints("stable rules", "memory");
    writePromptSplitReceipt(scope, key, receipt);
    expect(readPromptSplitReceipt(scope, key)).toEqual(receipt);
    expect(readPromptSplitReceipt(scope, randomUUID())).toBeNull();
  });

  it("round-trips the re-anchor turn counter and drops receipts on demand", () => {
    const scope = "test-driver";
    const key = randomUUID();
    const receipt = { ...promptSplitFingerprints("stable rules", "memory"), turnsSinceFull: 4 };
    writePromptSplitReceipt(scope, key, receipt);
    expect(readPromptSplitReceipt(scope, key)).toEqual(receipt);
    deletePromptSplitReceipt(scope, key);
    expect(readPromptSplitReceipt(scope, key)).toBeNull();
    deletePromptSplitReceipt(scope, key);
    deletePromptSplitReceipt(scope, randomUUID());
  });

  it("round-trips the last reported context size and drops invalid values", () => {
    const scope = "test-driver";
    const key = randomUUID();
    const receipt = { ...promptSplitFingerprints("stable rules", "memory"), lastUsed: 167218 };
    writePromptSplitReceipt(scope, key, receipt);
    expect(readPromptSplitReceipt(scope, key)).toEqual(receipt);
    for (const invalid of [0, -4096, "167218", null, undefined]) {
      writePromptSplitReceipt(scope, key, { ...receipt, lastUsed: invalid } as unknown as PromptSplitReceipt);
      expect(readPromptSplitReceipt(scope, key)?.lastUsed).toBeUndefined();
    }
    deletePromptSplitReceipt(scope, key);
  });

  it("retains the context high-water mark separately from the final report", () => {
    const scope = "test-driver";
    const key = randomUUID();
    const receipt = { ...promptSplitFingerprints("stable rules", "memory"), lastUsed: 75000, peakUsed: 100000 };
    writePromptSplitReceipt(scope, key, receipt);
    expect(readPromptSplitReceipt(scope, key)).toEqual(receipt);
    for (const invalid of [0, -4096, "100000", null, undefined]) {
      writePromptSplitReceipt(scope, key, { ...receipt, peakUsed: invalid } as unknown as PromptSplitReceipt);
      expect(readPromptSplitReceipt(scope, key)?.peakUsed).toBeUndefined();
    }
    deletePromptSplitReceipt(scope, key);
  });
});

describe("splitSessionPrompt", () => {
  const fullSystem = "stable rules.\n\nmemory";

  it("delivers the full prompt to an untracked session, then sends later turns bare", () => {
    const first = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first");
    expect(first.text).toBe(fullSystem + "\n\nfirst");
    const second = splitSessionPrompt("stable rules.", "memory", first.receipt, fullSystem, "second");
    expect(second.text).toBe("second");
  });

  it("rides a changed volatile half as a labelled note", () => {
    const first = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first");
    const second = splitSessionPrompt("stable rules.", "moved to Toronto", first.receipt, fullSystem, "second");
    expect(second.text).toBe(
      "Context from Perseva updated since this conversation started; it replaces any earlier copy:\n\nmoved to Toronto\n\nsecond",
    );
  });

  it("announces a cleared volatile half once", () => {
    const first = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first");
    const cleared = splitSessionPrompt("stable rules.", "", first.receipt, fullSystem, "cleared");
    expect(cleared.text).toContain("have been cleared");
    const still = splitSessionPrompt("stable rules.", "", cleared.receipt, fullSystem, "still");
    expect(still.text).toBe("still");
  });

  it("redelivers an unchanged volatile half on a turn that carries its own mention context", () => {
    const first = splitSessionPrompt("stable rules.", "Tagged: @Testy", null, fullSystem, "first");
    const untagged = splitSessionPrompt("stable rules.", "Tagged: @Testy", first.receipt, fullSystem, "untagged");
    expect(untagged.text).toBe("untagged");
    const tagged = splitSessionPrompt("stable rules.", "Tagged: @Testy", first.receipt, fullSystem, "tagged", true);
    expect(tagged.text).toContain("replaces any earlier copy");
    expect(tagged.text).toContain("Tagged: @Testy");
    expect(tagged.text.endsWith("tagged")).toBe(true);
  });

  it("re-delivers the full prompt when the stable half changes", () => {
    const first = splitSessionPrompt("old rules.", "memory", null, fullSystem, "first");
    const second = splitSessionPrompt("new rules.", "memory", first.receipt, "new rules.\n\nmemory", "second");
    expect(second.text).toBe("new rules.\n\nmemory\n\nsecond");
  });

  it("re-anchors the full prompt after the requested run of bare turns", () => {
    let state = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first", false, 3);
    expect(state.text).toBe(fullSystem + "\n\nfirst");
    expect(state.receipt.turnsSinceFull).toBe(0);
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "second", false, 3);
    expect(state.text).toBe("second");
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "third", false, 3);
    expect(state.text).toBe("third");
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "fourth", false, 3);
    expect(state.text).toBe("fourth");
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "fifth", false, 3);
    expect(state.text).toBe(fullSystem + "\n\nfifth");
    expect(state.receipt.turnsSinceFull).toBe(0);
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "sixth", false, 3);
    expect(state.text).toBe("sixth");
  });

  it("never re-anchors unless the caller opts in", () => {
    let state = splitSessionPrompt("stable rules.", "memory", null, fullSystem, "first");
    for (let turn = 2; turn <= 20; turn++) {
      state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "turn " + turn);
      expect(state.text).toBe("turn " + turn);
    }
  });

  it("counts a legacy receipt without a turn counter from zero", () => {
    const legacy = promptSplitFingerprints("stable rules.", "memory");
    let state = splitSessionPrompt("stable rules.", "memory", legacy, fullSystem, "first", false, 1);
    expect(state.text).toBe("first");
    state = splitSessionPrompt("stable rules.", "memory", state.receipt, fullSystem, "second", false, 1);
    expect(state.text).toBe(fullSystem + "\n\nsecond");
  });
});

describe("volatileNoteBlocks", () => {
  const CLOCK = "Current time when this message was sent: Sunday, 2026-11-15 03:20 Asia/Calcutta (India time, UTC+05:30).";
  const launch = "<system-reminder>\nThis part of your instructions changes from turn to turn, so it arrives here instead of in the system prompt. It replaces any earlier copy:\n\nmemory";

  it("gives the changing instructions as a note of the engine's own kind, and the message as a block of its own", () => {
    expect(volatileNoteBlocks("hello", { whole: true, text: "memory" }, true)).toEqual([`${launch}\n</system-reminder>`, "hello"]);
    expect(volatileNoteBlocks("hello", { whole: true, text: "memory" })).toEqual(["<system-reminder>\nThis part of your instructions changed since this session started. It replaces the earlier copy:\n\nmemory\n</system-reminder>", "hello"]);
    expect(volatileNoteBlocks("hello", { whole: true, text: "" })).toEqual(["<system-reminder>\nThe notes that were in your instructions when this session started have been cleared.\n</system-reminder>", "hello"]);
    expect(volatileNoteBlocks("", { whole: true, text: "memory" }, true)).toEqual([`${launch}\n</system-reminder>`]);
  });

  it("takes the line saying when the message was sent into the note, so the message stands alone", () => {
    expect(volatileNoteBlocks(`${CLOCK}\n\nRemember: I prefer short answers.`, { whole: true, text: "memory" }, true)).toEqual([`${launch}\n\n${CLOCK}\n</system-reminder>`, "Remember: I prefer short answers."]);
    // With a second line riding on the clock, both go in; a message of several paragraphs stays whole.
    const more = volatileNoteBlocks(`${CLOCK}\nYou are close to your limit.\n\nFirst.\n\nSecond.`, { whole: true, text: "memory" });
    expect(more[0]!.endsWith(`${CLOCK}\nYou are close to your limit.\n</system-reminder>`)).toBe(true);
    expect(more[1]).toBe("First.\n\nSecond.");
    // A message that only mentions the time is the person's own.
    expect(volatileNoteBlocks("What is the current time?", { whole: true, text: "memory" }, true)[1]).toBe("What is the current time?");
  });
});

describe("a prompt made of sections", () => {
  const rules = "# Your soul\nBe brief.\n\n# Computer\nYour computer is off.\n\n# Team\nAda, Bo.";
  const notes = "# Memory\nHow memory works, at length.\n\n# Working memory\nNothing yet.";
  const full = (stable: string, volatile: string) => `${stable}\n\n${volatile}`;

  it("sends a changed standing section by itself, not the whole prompt again", () => {
    const first = splitSessionPrompt(rules, notes, null, full(rules, notes), "first");
    expect(first.text).toBe(`${full(rules, notes)}\n\nfirst`);
    const on = rules.replace("Your computer is off.", "Your computer is on.");
    const second = splitSessionPrompt(on, notes, first.receipt, full(on, notes), "second");
    expect(second.text).toBe(`${CHANGED_SECTIONS_NOTE_PREFIX}\n\n# Computer\nYour computer is on.\n\nsecond`);
    expect(second.receipt.turnsSinceFull).toBe(1);
    // The receipt now holds the new copy: the next turn says nothing.
    expect(splitSessionPrompt(on, notes, second.receipt, full(on, notes), "third").text).toBe("third");
  });

  it("sends only the changing section that changed: standing guidance beside it is not said every turn", () => {
    const first = splitSessionPrompt(rules, notes, null, full(rules, notes), "first");
    const later = notes.replace("Nothing yet.", "Decided: ship Friday.");
    const second = splitSessionPrompt(rules, later, first.receipt, full(rules, later), "second");
    expect(second.text).toBe(`${CHANGED_SECTIONS_NOTE_PREFIX}\n\n# Working memory\nDecided: ship Friday.\n\nsecond`);
    expect(second.text).not.toContain("How memory works");
  });

  it("says when a changing section has gone, and gives a new one in full", () => {
    const withPlan = `${notes}\n\n# Plan\nShip on the 20th.`;
    const first = splitSessionPrompt(rules, withPlan, null, full(rules, withPlan), "first");
    const second = splitSessionPrompt(rules, notes, first.receipt, full(rules, notes), "second");
    expect(second.text).toBe(`${CHANGED_SECTIONS_NOTE_PREFIX}\n\n${GONE_SECTIONS_LEAD} # Plan.\n\nsecond`);
    const third = splitSessionPrompt(rules, withPlan, second.receipt, full(rules, withPlan), "third");
    expect(third.text).toBe(`${CHANGED_SECTIONS_NOTE_PREFIX}\n\n# Plan\nShip on the 20th.\n\nthird`);
  });

  it("never withdraws what was recalled earlier: a turn with nothing new recalled says nothing about it", () => {
    const withRecall = `${notes}\n\n# Recalled from memory\nThe launch is on the 20th.`;
    const first = splitSessionPrompt(rules, withRecall, null, full(rules, withRecall), "first");
    const second = splitSessionPrompt(rules, notes, first.receipt, full(rules, notes), "second");
    expect(second.text).toBe("second");
  });

  it("sends everything again when most of the standing half changed, a standing section went, or the receipt predates sections", () => {
    const first = splitSessionPrompt(rules, notes, null, full(rules, notes), "first");
    const rewritten = "# Your soul\nBe thorough, careful and slow.\n\n# Computer\nYou have none now.\n\n# Team\nNobody.";
    expect(splitSessionPrompt(rewritten, notes, first.receipt, full(rewritten, notes), "x").text).toBe(`${full(rewritten, notes)}\n\nx`);
    const fewer = "# Your soul\nBe brief.\n\n# Team\nAda, Bo.";
    expect(splitSessionPrompt(fewer, notes, first.receipt, full(fewer, notes), "x").text).toBe(`${full(fewer, notes)}\n\nx`);
    const legacy = promptSplitFingerprints(rules, notes);
    const on = rules.replace("off", "on");
    expect(splitSessionPrompt(on, notes, legacy, full(on, notes), "x").text).toBe(`${full(on, notes)}\n\nx`);
  });

  it("tells two sections under one heading apart by their order", () => {
    const twice = "# Notes\nfirst\n\n# Notes\nsecond";
    const first = splitSessionPrompt(rules, twice, null, full(rules, twice), "a");
    const changed = "# Notes\nfirst\n\n# Notes\nsecond, amended";
    expect(splitSessionPrompt(rules, changed, first.receipt, full(rules, changed), "b").text)
      .toBe(`${CHANGED_SECTIONS_NOTE_PREFIX}\n\n# Notes\nsecond, amended\n\nb`);
  });
});

describe("volatileUpdate", () => {
  const half = (goal: string, memory = "likes tea") => `# Working memory\n${memory}\n\n# Goal\n${goal}\n\n# Files\nreport.md`;

  it("tells a session that holds the half only the part that changed, however often one line moves", () => {
    let sent = volatileUpdate(half("step 1 of 25"), null);
    expect(sent.say).toEqual({ whole: true, text: half("step 1 of 25") });
    let added = 0;
    for (let step = 2; step <= 25; step++) {
      const next = volatileUpdate(half(`step ${step} of 25`), sent.sections);
      expect(next.say).toEqual({ whole: false, text: `# Goal\nstep ${step} of 25` });
      added += next.say!.text.length;
      sent = next;
    }
    // 24 steps add 24 copies of one line, never 24 copies of the half.
    expect(added).toBeLessThan(half("step 25 of 25").length * 12);
    expect(volatileUpdate(half("step 25 of 25"), sent.sections).say).toBeNull();
  });

  it("says all of it when nothing was sent, when every part changed, and when asked to", () => {
    const first = volatileUpdate(half("a"), null);
    expect(volatileUpdate("", null).say).toBeNull();
    expect(volatileUpdate(half("a"), first.sections, true).say).toEqual({ whole: true, text: half("a") });
    expect(volatileUpdate("# Other\nnew", first.sections).say).toEqual({ whole: true, text: "# Other\nnew" });
    // Emptied: the session is told its notes are gone, once.
    const emptied = volatileUpdate("", first.sections);
    expect(emptied.say).toEqual({ whole: true, text: "" });
    expect(volatileUpdate("", emptied.sections).say).toBeNull();
  });

  it("names a part that went, and does not withdraw what was only ever added", () => {
    const first = volatileUpdate(`${half("a")}\n\n# Recalled from memory\nan old note`, null);
    const next = volatileUpdate("# Working memory\nlikes tea\n\n# Goal\na", first.sections);
    expect(next.say).toEqual({ whole: false, text: `${GONE_SECTIONS_LEAD} # Files.` });
    // Recall on one turn and none on the next: nothing is said, so what was recalled still stands.
    const recalled = volatileUpdate("# Goal\na\n\n# Recalled from memory\nAcme is worth 40k", null);
    expect(volatileUpdate("# Goal\na", recalled.sections).say).toBeNull();
    // Every other part changed with it: the change is said as parts, never as a whole that would replace the recall.
    expect(volatileUpdate("# Goal\nb", recalled.sections).say).toEqual({ whole: false, text: "# Goal\nb" });
    expect(volatileUpdate("", recalled.sections).say).toEqual({ whole: false, text: `${GONE_SECTIONS_LEAD} # Goal.` });
  });

  it("is worded for a driver's message the way each kind of update was always worded", () => {
    expect(volatileUpdateNote(null, true)).toBe("");
    expect(volatileUpdateNote({ whole: true, text: "memory" }, false)).toBe(volatileContextNote("memory", false));
    expect(volatileUpdateNote({ whole: true, text: "" }, true)).toContain("have been cleared");
    expect(volatileUpdateNote({ whole: false, text: "# Goal\nb" }, true)).toBe(`${CHANGED_SECTIONS_NOTE_PREFIX}\n\n# Goal\nb`);
    expect(volatileNoteBlocks("hello", { whole: false, text: "# Goal\nb" })[0]).toBe(`<system-reminder>\n${CHANGED_SECTIONS_NOTE_PREFIX}\n\n# Goal\nb\n</system-reminder>`);
  });
});
