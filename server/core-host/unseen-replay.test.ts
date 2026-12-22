// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { rebuildRoom, replayRoom } from "../../core/context/replay.ts";
import { selectReplay, type ReplayEntry } from "../context-rebuild.ts";
import { renderUnseen, UNSEEN_MAX_MESSAGES, type UnseenMessage } from "../delta-context.ts";

const say = (n: number, text = `Message number ${n} about the March report.`): UnseenMessage => ({ id: `m${n}`, role: n % 2 ? "user" : "assistant", text });

describe("what a core bot's turn is given of the messages its session missed", () => {
  it("carries every one of thirty messages whole, in order, where the server's rule shows twelve", () => {
    const missed = Array.from({ length: 30 }, (_unused, index) => say(index + 1));
    const plain = renderUnseen(missed);
    expect(plain.placed).toHaveLength(UNSEEN_MAX_MESSAGES);
    expect(plain.block).toContain("(18 older unseen messages are not shown in this turn.)");

    const core = renderUnseen(missed, replayRoom(1));
    expect(core.placed).toEqual(missed.map((m) => m.id));
    expect(core.block).not.toContain("not shown in this turn");
    const at = missed.map((m) => core.block.indexOf(m.text));
    expect(at.every((position) => position > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("gives the newest whole and the older by their opening, says so, and counts each as given", () => {
    const long = (n: number) => say(n, `Message number ${n}. ${"detail ".repeat(400)}END${n}`);
    const missed = Array.from({ length: 12 }, (_unused, index) => long(index + 1));
    const room = { bytes: 9_000, messages: 200, openingChars: 200 };
    const out = renderUnseen(missed, room);
    expect(out.placed).toEqual(missed.map((m) => m.id));
    // About 2,800 bytes each: the newest three fit whole.
    for (const n of [10, 11, 12]) expect(out.block).toContain(`END${n}`);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      expect(out.block).not.toContain(`END${n}\n`);
      expect(out.block).toContain(`Message number ${n}. detail`);
    }
    expect(out.block).toContain("(The oldest 9 messages are too many to carry whole: each one marked so is given by its opening, and the conversation holds it in full.)");
    expect(out.block.match(/\(its opening only; \d+ characters in full\)/g)).toHaveLength(9);
    expect(out.block).not.toContain("not shown in this turn");
  });

  it("does not mark a short message as cut when it goes in among the opened ones", () => {
    const missed = [say(1, "ok"), say(2, "x".repeat(5_000)), say(3, "y".repeat(5_000))];
    const out = renderUnseen(missed, { bytes: 6_000, messages: 200, openingChars: 200 });
    expect(out.block).toContain("User: ok");
    expect(out.block.match(/its opening only/g)).toHaveLength(1);
  });

  it("keeps a teammate's result whole whatever the room, as the server's rule does", () => {
    const result = { id: "r1", role: "assistant" as const, text: `Result: ${"finding ".repeat(3_000)}LAST`, keep: true };
    const out = renderUnseen([say(1), result, say(2)], { bytes: 100, messages: 1, openingChars: 20 });
    expect(out.block).toContain("LAST");
    expect(out.placed).toContain("r1");
    expect(out.placed).toHaveLength(3);
  });

  it("makes the oldest wait only past every bound, says how many, and never counts them as given", () => {
    const missed = Array.from({ length: 1_200 }, (_unused, index) => say(index + 1));
    const out = renderUnseen(missed, replayRoom(1));
    const waiting = missed.length - out.placed.length;
    expect(waiting).toBeGreaterThan(0);
    expect(out.block).toContain(`(${waiting} older unseen messages are not shown in this turn.)`);
    // What waits is the oldest, so the next turn's replay still has it to give.
    expect(out.placed).not.toContain("m1");
    expect(out.placed).toContain("m1200");
    expect(Buffer.byteLength(out.block, "utf8")).toBeLessThan(3 * replayRoom(1).bytes);
  });

  it("without room is the server's rule, word for word", () => {
    const missed = Array.from({ length: 5 }, (_unused, index) => say(index + 1));
    expect(renderUnseen(missed, undefined)).toEqual(renderUnseen(missed));
  });
});

describe("what a core bot's session started anew is given of the conversation", () => {
  const line = (n: number, text = `Line ${n} of the conversation about the March report.`): ReplayEntry => ({ id: `m${n}`, role: n % 2 ? "user" : "assistant", text });
  const roomFor = (slabNumber: number) => {
    const room = rebuildRoom(slabNumber, 24_000);
    return { budgetBytes: room.bytes, maxMessages: room.messages, openings: { chars: room.openingChars, bytes: room.openingBytes } };
  };

  it("carries all of a sixty-message conversation, where the server's rule keeps forty and counts the rest out", () => {
    const history = Array.from({ length: 60 }, (_unused, index) => line(index + 1));
    const plain = selectReplay(history, { budgetBytes: 24_000 });
    expect(plain.dropped).toBe(20);
    expect(plain.transcript[0]!.text).toBe("[20 earlier messages omitted from this context; full history remains in the app.]");

    const core = selectReplay(history, roomFor(1));
    expect(core.dropped).toBe(0);
    expect(core.transcript.map((entry) => entry.id)).toEqual(history.map((entry) => entry.id));
    expect(core.representedIds).toEqual(history.map((entry) => entry.id));
  });

  it("gives what does not fit whole by its opening, oldest first, says so once, and counts it as given", () => {
    const long = (n: number) => line(n, `Line ${n}. ${"detail ".repeat(600)}END${n}`);
    const history = Array.from({ length: 12 }, (_unused, index) => long(index + 1));
    // About 4,200 bytes each in 24,000: the newest five fit whole.
    const out = selectReplay(history, roomFor(1));
    const texts = out.transcript.map((entry) => entry.text);
    expect(out.dropped).toBe(0);
    expect(texts[0]).toBe("[The next 7 messages are too old to carry whole: each one marked so is given by its opening, and the app holds it in full.]");
    expect(out.transcript.slice(1).map((entry) => entry.id)).toEqual(history.map((entry) => entry.id));
    for (const n of [1, 2, 3, 4, 5, 6, 7]) {
      expect(texts[n]).toMatch(new RegExp(`^\\[Its opening only; \\d+ characters in full\\.\\] Line ${n}\\. detail`));
      expect(texts[n]).not.toContain(`END${n}`);
      expect(texts[n]!.length).toBeLessThan(300);
    }
    for (const n of [8, 9, 10, 11, 12]) expect(texts[n]).toContain(`END${n}`);
    expect(out.representedIds).toEqual(history.map((entry) => entry.id));
  });

  it("counts out only what even openings have no room for, and says how many", () => {
    const history = Array.from({ length: 900 }, (_unused, index) => line(index + 1, `Line ${index + 1}. ${"word ".repeat(80)}`));
    const out = selectReplay(history, roomFor(1));
    expect(out.dropped).toBeGreaterThan(0);
    expect(out.transcript[0]!.text).toBe(`[${out.dropped} earlier messages omitted from this context; full history remains in the app.]`);
    const given = out.transcript.filter((entry) => entry.id).map((entry) => entry.id);
    // What is given is the newest run, unbroken: nothing in the middle is skipped.
    expect(given).toEqual(history.slice(history.length - given.length).map((entry) => entry.id));
    expect(given.length + out.dropped).toBe(history.length);
    expect(Buffer.byteLength(out.transcript.map((entry) => entry.text).join("\n"))).toBeLessThan(24_000 + 6_000 + 2_000);
  });

  it("gives a conversation that had grown large far more than its last pages", () => {
    const history = Array.from({ length: 300 }, (_unused, index) => line(index + 1, `Line ${index + 1}. ${"finding ".repeat(100)}`));
    expect(selectReplay(history, { budgetBytes: 24_000 }).dropped).toBeGreaterThan(260);
    const big = selectReplay(history, roomFor(17));
    expect(big.dropped).toBe(0);
    expect(big.transcript.filter((entry) => entry.text.startsWith("[Its opening only")).length).toBeLessThan(60);
  });

  it("without openings is the server's rule, entry for entry", () => {
    const history = Array.from({ length: 70 }, (_unused, index) => line(index + 1));
    expect(selectReplay(history, { budgetBytes: 24_000, maxMessages: 40 })).toEqual(selectReplay(history, { budgetBytes: 24_000 }));
  });
});
