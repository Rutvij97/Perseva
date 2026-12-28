// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { manualClock, memoryFs } from "../testing/memory-ports.ts";
import { openEventLog, OUTCOMES_KEPT, WriterFenced } from "./log.ts";

const PATH = "conversations/c1/events.ndjson";

function fresh() {
  const fs = memoryFs();
  const clock = manualClock();
  return { fs, clock, open: () => openEventLog({ fs, clock, path: PATH }) };
}

describe("event log", () => {
  it("numbers events from 1 and stamps the writer and the time", () => {
    const { clock, open } = fresh();
    const log = open();
    log.claim("run-a");
    const first = log.append("run-a", { type: "turn.started", turnId: "t1", purpose: "person_turn" });
    clock.advance(5);
    const second = log.append("run-a", { type: "tool.started", turnId: "t1", callId: "c1", tool: "shell" });
    expect([first.seq, second.seq]).toEqual([1, 2]);
    expect(second.at - first.at).toBe(5);
    expect(second.writer).toBe("run-a");
  });

  it("refuses a write from anyone but the single claimed writer", () => {
    const log = fresh().open();
    expect(() => log.append("run-a", { type: "turn.started", turnId: "t1", purpose: "x" })).toThrow(WriterFenced);
    log.claim("run-a");
    expect(() => log.claim("run-b")).toThrow(WriterFenced);
    expect(() => log.append("run-b", { type: "turn.started", turnId: "t1", purpose: "x" })).toThrow(WriterFenced);
    expect(log.events()).toHaveLength(0);
  });

  it("a superseded writer cannot commit after it released", () => {
    const log = fresh().open();
    log.claim("run-a");
    log.release("run-a");
    log.claim("run-b");
    expect(() => log.append("run-a", { type: "turn.started", turnId: "t1", purpose: "x" })).toThrow(WriterFenced);
    log.release("run-a");
    expect(() => log.claim("run-c")).toThrow(WriterFenced);
  });

  it("claiming twice by the same writer is allowed", () => {
    const log = fresh().open();
    log.claim("run-a");
    expect(() => log.claim("run-a")).not.toThrow();
  });

  it("tracks open turns, tool calls and questions, and closes them on settle", () => {
    const log = fresh().open();
    log.claim("w");
    log.append("w", { type: "turn.started", turnId: "t1", purpose: "person_turn" });
    log.append("w", { type: "tool.started", turnId: "t1", callId: "c1", tool: "shell" });
    log.append("w", { type: "tool.started", turnId: "t1", callId: "c2", tool: "read" });
    log.append("w", { type: "tool.finished", turnId: "t1", callId: "c1", ok: true });
    log.append("w", { type: "question.opened", turnId: "t1", questionId: "q1" });
    expect(log.state()).toMatchObject({ openTurns: ["t1"], openToolCalls: { t1: ["c2"] }, openQuestions: ["q1"] });
    log.append("w", { type: "question.answered", questionId: "q1", status: "answered" });
    log.append("w", { type: "turn.settled", turnId: "t1", outcome: { kind: "replied", messageId: "m9" } });
    expect(log.state()).toMatchObject({ openTurns: [], openToolCalls: {}, openQuestions: [], outcomes: { t1: { kind: "replied", messageId: "m9" } } });
  });

  it("rebuilds the same state from the file after a restart", () => {
    const { open } = fresh();
    const before = open();
    before.claim("w");
    before.append("w", { type: "turn.started", turnId: "t1", purpose: "person_turn" });
    before.append("w", { type: "tool.started", turnId: "t1", callId: "c1", tool: "shell" });
    before.append("w", { type: "turn.settled", turnId: "t1", outcome: { kind: "replied", messageId: "m1" } });
    before.append("w", { type: "turn.started", turnId: "t2", purpose: "goal_continuation" });
    const after = open();
    expect(after.state()).toEqual(before.state());
    expect(after.events()).toEqual(before.events());
  });

  it("recover settles each open turn as failed by restart, once", () => {
    const { open } = fresh();
    const before = open();
    before.claim("w");
    before.append("w", { type: "turn.started", turnId: "t1", purpose: "person_turn" });
    before.append("w", { type: "turn.started", turnId: "t2", purpose: "job_wake" });
    before.append("w", { type: "turn.settled", turnId: "t1", outcome: { kind: "replied", messageId: "m1" } });

    const restarted = open();
    restarted.claim("boot");
    expect(restarted.recover("boot")).toEqual(["t2"]);
    expect(restarted.state().outcomes.t2).toEqual({ kind: "failed", failure: "restart", detail: "The app restarted while this turn was running." });
    expect(restarted.recover("boot")).toEqual([]);

    const again = open();
    again.claim("boot-2");
    expect(again.recover("boot-2")).toEqual([]);
    expect(again.events().filter((event) => event.type === "turn.settled" && event.turnId === "t2")).toHaveLength(1);
  });

  it("drops a line cut short by a crash and keeps everything acknowledged before it", () => {
    const { fs, open } = fresh();
    const log = open();
    log.claim("w");
    log.append("w", { type: "turn.started", turnId: "t1", purpose: "person_turn" });
    log.append("w", { type: "tool.started", turnId: "t1", callId: "c1", tool: "shell" });
    fs.files.set(PATH, fs.files.get(PATH)! + '{"type":"tool.finished","turnId":"t1","callI');

    const reopened = open();
    expect(reopened.events()).toHaveLength(2);
    reopened.claim("w2");
    const next = reopened.append("w2", { type: "tool.finished", turnId: "t1", callId: "c1", ok: false });
    expect(next.seq).toBe(3);
    expect(open().events()).toHaveLength(3);
  });

  it("keeps a copy of a log damaged in the middle, and none for a last line a crash cut short", () => {
    const { fs, open } = fresh();
    const log = open();
    log.claim("w");
    log.append("w", { type: "turn.started", turnId: "t1", purpose: "person_turn" });
    log.append("w", { type: "tool.started", turnId: "t1", callId: "c1", tool: "shell" });
    log.append("w", { type: "tool.finished", turnId: "t1", callId: "c1", ok: true });
    const [one, two, three] = fs.files.get(PATH)!.split("\n");
    fs.files.set(PATH, `${one}\n${two}\n{"cut":`);
    expect(open().events()).toHaveLength(2);
    expect(fs.files.has(`${PATH}.unreadable`)).toBe(false);

    const damaged = `${one}\n{"damaged\n${three}\n`;
    fs.files.set(PATH, damaged);
    expect(open().events()).toHaveLength(1);
    expect(fs.files.get(`${PATH}.unreadable`)).toBe(damaged);
    expect(fs.files.get(PATH)).toBe(`${one}\n`);
  });

  it("stops reading at a gap in the sequence", () => {
    const { fs, open } = fresh();
    const line = (seq: number) => JSON.stringify({ type: "turn.started", turnId: `t${seq}`, purpose: "x", seq, at: 1, writer: "w" }) + "\n";
    fs.files.set(PATH, line(1) + line(2) + line(4));
    expect(open().events().map((event) => event.seq)).toEqual([1, 2]);
  });

  it("an append that fails on disk changes nothing in memory", () => {
    const { fs, open } = fresh();
    const log = open();
    log.claim("w");
    log.append("w", { type: "turn.started", turnId: "t1", purpose: "x" });
    fs.failNextWrite();
    expect(() => log.append("w", { type: "turn.settled", turnId: "t1", outcome: { kind: "replied", messageId: "m" } })).toThrow("write failed");
    expect(log.events()).toHaveLength(1);
    expect(log.state().openTurns).toEqual(["t1"]);
    expect(log.append("w", { type: "turn.settled", turnId: "t1", outcome: { kind: "replied", messageId: "m" } }).seq).toBe(2);
  });

  it("starts empty when there is no file", () => {
    const log = fresh().open();
    expect(log.events()).toEqual([]);
    expect(log.state()).toEqual({ lastSeq: 0, openTurns: [], openToolCalls: {}, openQuestions: [], outcomes: {} });
  });
});

describe("a long event log", () => {
  const small = (fs = memoryFs(), clock = manualClock()) => ({ fs, clock, open: () => openEventLog({ fs, clock, path: PATH, trimAbove: 20, trimKeep: 5 }) });
  const turn = (log: ReturnType<typeof openEventLog>, id: string) => {
    log.append("w", { type: "turn.started", turnId: id, purpose: "x" });
    log.append("w", { type: "turn.settled", turnId: id, outcome: { kind: "replied", messageId: id } });
  };

  it("is trimmed to its newest events behind one line that carries the state so far", () => {
    const { fs, open } = small();
    const log = open();
    log.claim("w");
    log.append("w", { type: "turn.started", turnId: "open-early", purpose: "x" });
    log.append("w", { type: "question.opened", turnId: "open-early", questionId: "q1" });
    for (let i = 0; i < 12; i++) turn(log, `t${i}`);
    expect(log.events().length).toBeLessThanOrEqual(20);
    expect(log.events().length).toBeGreaterThanOrEqual(5);
    const text = fs.readText(PATH)!.trim().split("\n");
    expect(JSON.parse(text[0]!)).toMatchObject({ type: "log.trimmed" });
    expect(text.length).toBe(log.events().length + 1);
    expect(log.state()).toMatchObject({ lastSeq: 26, openTurns: ["open-early"], openQuestions: ["q1"] });
    expect(log.state().outcomes.t0).toMatchObject({ kind: "replied" });
    expect(log.append("w", { type: "goal.changed", goalId: "g", status: "active" }).seq).toBe(27);
  });

  it("reads back to the same state after a restart, and a turn left open before the trim is still settled by recover", () => {
    const { fs, clock, open } = small();
    const log = open();
    log.claim("w");
    log.append("w", { type: "turn.started", turnId: "open-early", purpose: "x" });
    for (let i = 0; i < 15; i++) turn(log, `t${i}`);
    const reopened = openEventLog({ fs, clock, path: PATH, trimAbove: 20, trimKeep: 5 });
    expect(reopened.state()).toEqual(log.state());
    expect(reopened.events()).toEqual(log.events());
    reopened.claim("w2");
    expect(reopened.recover("w2")).toEqual(["open-early"]);
    expect(reopened.state().outcomes["open-early"]).toMatchObject({ failure: "restart" });
  });

  it("keeps only the newest turns' outcomes through a trim", () => {
    const fs = memoryFs();
    const clock = manualClock();
    const log = openEventLog({ fs, clock, path: PATH, trimAbove: 2 * OUTCOMES_KEPT + 400, trimKeep: 10 });
    log.claim("w");
    for (let i = 0; i < OUTCOMES_KEPT + 250; i++) turn(log, `t${i}`);
    const outcomes = Object.keys(log.state().outcomes);
    expect(outcomes.length).toBeLessThanOrEqual(OUTCOMES_KEPT + 60);
    expect(log.state().outcomes.t0).toBeUndefined();
    expect(log.state().outcomes[`t${OUTCOMES_KEPT + 249}`]).toMatchObject({ kind: "replied" });
  });

  it("a trim that cannot be written loses nothing and is tried again", () => {
    const memory = memoryFs();
    const clock = manualClock();
    let refuse = true;
    const fs = { ...memory, writeAtomic: (path: string, content: string) => { if (refuse) throw new Error("disk full"); memory.writeAtomic(path, content); } };
    const log = openEventLog({ fs, clock, path: PATH, trimAbove: 20, trimKeep: 5 });
    log.claim("w");
    for (let i = 0; i < 15; i++) turn(log, `t${i}`);
    expect(log.events()).toHaveLength(30);
    expect(log.state().lastSeq).toBe(30);
    refuse = false;
    turn(log, "after");
    expect(log.events().length).toBeLessThanOrEqual(20);
    expect(log.state().lastSeq).toBe(32);
    expect(log.state().outcomes.t0).toMatchObject({ kind: "replied" });
    expect(openEventLog({ fs, clock, path: PATH, trimAbove: 20, trimKeep: 5 }).state()).toEqual(log.state());
  });

  it("stops reading at a gap after the first line, and ignores a trim line that is not first", () => {
    const { fs, clock, open } = small();
    const log = open();
    log.claim("w");
    for (let i = 0; i < 12; i++) turn(log, `t${i}`);
    const lines = fs.readText(PATH)!.trim().split("\n");
    fs.writeAtomic(PATH, [lines[0], lines[1], lines[3], lines[0]].join("\n") + "\n");
    const reopened = openEventLog({ fs, clock, path: PATH, trimAbove: 20, trimKeep: 5 });
    expect(reopened.events()).toHaveLength(1);
    expect(fs.readText(PATH)!.trim().split("\n")).toHaveLength(2);
  });

  it("after a restart closes the questions the dead turns left open, once", () => {
    const fs = memoryFs();
    const clock = manualClock();
    const first = openEventLog({ fs, clock, path: "/q/events.ndjson" });
    first.claim("a");
    first.append("a", { type: "turn.started", turnId: "t1", purpose: "person_turn" });
    first.append("a", { type: "question.opened", turnId: "t1", questionId: "q1" });
    const again = openEventLog({ fs, clock, path: "/q/events.ndjson" });
    again.claim("b");
    expect(again.recover("b")).toEqual(["t1"]);
    expect(again.state()).toMatchObject({ openTurns: [], openQuestions: [] });
    const count = again.events().length;
    expect(again.recover("b")).toEqual([]);
    expect(again.events()).toHaveLength(count);
  });
});
