// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { projectForClient, type HostLine } from "./access/view.ts";
import { openEventLog, type ConversationEvent } from "./events/log.ts";
import { counts, isFinished, MAX_ITEMS, type Goal } from "./goals/goal.ts";
import { afterTurn } from "./goals/loop.ts";
import { openGoalStore } from "./goals/store.ts";
import { parseThing, rememberThing, serializeThing, thingPath, THING_KINDS, type Thing } from "./memory/things.ts";
import { manualClock, memoryFs } from "./testing/memory-ports.ts";
import { runGoalTool } from "./tools/goal.ts";
import { createGovernor } from "./usage/governor.ts";

/** A small seeded generator: the same seed gives the same run, so a failure names a seed that replays it. */
function rng(seed: number) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state / 0x1_0000_0000;
  };
  const int = (max: number) => Math.floor(next() * max);
  const pick = <T>(list: readonly T[]): T => list[int(list.length)]!;
  return { next, int, pick };
}

const WORDS = ["", " ", "a", "file it", "x".repeat(300), "ünï çødé", "अनिका", "田中", "line\nbreak", "[[link]]", "kind: person", "# heading", "- item", "tab\there", "😀", "null", "__proto__", "constructor", "1", "999"];
const SEEDS = Array.from({ length: 60 }, (_, index) => index + 1);

describe("the goal rules, under any sequence of calls", () => {
  it.each(SEEDS)("seed %i: never two items doing, never a completed goal with work left, never a count that does not add up", (seed) => {
    const r = rng(seed);
    const fs = memoryFs();
    const store = openGoalStore(fs, "/g.json");
    let now = 1;
    let id = 0;
    const ctx = () => ({ store, conversationId: "c", botId: "b", now: now++, newId: () => `g${++id}` });
    const anyId = () => r.pick(["1", "2", "3", "4", "7", "60", "61", "0", "-1", "abc", "", ...WORDS.slice(0, 4)]);
    const text = () => r.pick(WORDS);
    for (let step = 0; step < 150; step++) {
      const before = store.current("c");
      const choice = r.int(10);
      if (choice === 0) runGoalTool("goal_open", { objective: text(), done_when: text(), items: Array.from({ length: r.int(5) }, text) }, ctx());
      else if (choice <= 5) {
        runGoalTool("goal_items", {
          ...(r.int(2) ? { add: Array.from({ length: r.int(3) }, () => ({ text: text(), ...(r.int(4) === 0 ? { parent_id: anyId() } : {}) })) } : {}),
          ...(r.int(2) ? { update: Array.from({ length: r.int(3) }, () => ({ id: anyId(), ...(r.int(3) ? { status: r.pick(["open", "doing", "done", "cancelled", "finished", 7]) } : {}), ...(r.int(3) === 0 ? { note: text() } : {}), ...(r.int(4) === 0 ? { text: text() } : {}) })) } : {}),
          ...(r.int(3) === 0 ? { cancel: Array.from({ length: r.int(3) }, anyId) } : {}),
          ...(r.int(5) === 0 ? { done_when: text() } : {}),
        }, ctx());
      } else if (choice === 6) runGoalTool("goal_finish", r.int(2) ? { outcome: "completed", delivered: true, checked: "whole", evidence: text() } : { outcome: "blocked", blocker: r.pick(["captcha", "Captcha.", "site down", ""]) }, ctx());
      else if (choice === 7) runGoalTool("goal_read", {}, ctx());
      else if (choice === 8) runGoalTool(r.pick(["goal_items", "goal_finish", "goal_open", "nope"]), r.pick([null, 7, "x", [], { add: "x" }, { update: [null] }, { cancel: [7] }, { outcome: 7 }]), ctx());
      else {
        // A turn settles: the loop may count it, continue, or pause.
        const current = store.current("c");
        if (current) {
          const stepped = afterTurn(current, { toolCalls: r.int(3), replyDigest: r.pick(["a", "b", "c"]), itemsChanged: r.int(2) === 0, continuation: r.int(2) === 0 }, now++);
          if (stepped.goal) store.save(stepped.action === "pause" ? { ...stepped.goal, status: "paused", pauseReason: stepped.reason, pauseDetail: stepped.detail, pauseWhy: stepped.why } : stepped.goal);
        }
      }

      const all = store.all();
      expect(all.filter((goal) => goal.conversationId === "c" && !isFinished(goal)).length, "one unfinished goal a conversation").toBeLessThanOrEqual(1);
      for (const goal of all) check(goal);
      const after = store.current("c");
      // A goal that was there and is no longer current has finished, and stays finished and unchanged from then on.
      if (before && (!after || after.id !== before.id)) expect(isFinished(store.get(before.id)!), "a goal leaves only by finishing").toBe(true);
    }
    // What is on disk reads back as the same goals.
    expect(openGoalStore(fs, "/g.json").all()).toEqual(store.all());
  });

  function check(goal: Goal): void {
    const c = counts(goal);
    expect(goal.items.filter((item) => item.status === "doing").length, "at most one item doing").toBeLessThanOrEqual(1);
    expect(c.done + c.open + c.doing, "counts add up").toBe(c.total);
    expect(c.total + c.cancelled).toBe(goal.items.length);
    expect(goal.items.length).toBeLessThanOrEqual(MAX_ITEMS);
    expect(new Set(goal.items.map((item) => item.id)).size, "item ids are never reused").toBe(goal.items.length);
    for (const item of goal.items) {
      expect(item.text.trim().length, "no empty item").toBeGreaterThan(0);
      expect(item.text.length).toBeLessThanOrEqual(200);
      expect(item.text).not.toMatch(/[\n\t]/);
      if (item.parentId !== undefined) expect(goal.items.some((other) => other.id === item.parentId), "a parent that exists").toBe(true);
    }
    expect(goal.objective.trim().length).toBeGreaterThan(0);
    if (goal.status === "completed") {
      expect(c.open + c.doing, "nothing left when completed").toBe(0);
      expect(c.done, "something done when completed").toBeGreaterThan(0);
      expect(goal.evidence?.trim().length ?? 0, "evidence when completed").toBeGreaterThan(0);
    }
    if (goal.status === "blocked") expect(goal.blocker?.trim().length ?? 0).toBeGreaterThan(0);
    expect(goal.turns).toBeGreaterThanOrEqual(0);
    expect(goal.idleTurns).toBeGreaterThanOrEqual(0);
  }
});

describe("the event log, whatever is written and wherever it is cut", () => {
  it.each(SEEDS.slice(0, 30))("seed %i: reading back never throws, never invents an event, and keeps every line before a cut", (seed) => {
    const r = rng(seed);
    const fs = memoryFs();
    const clock = manualClock();
    const open = () => { const log = openEventLog({ fs, clock, path: "/l.ndjson", trimAbove: 40, trimKeep: 10 }); log.claim("w"); return log; };
    let log = open();
    const turns: string[] = [];
    for (let step = 0; step < 120; step++) {
      const kind = r.int(6);
      const turnId = kind === 0 || turns.length === 0 ? `t${step}` : r.pick(turns);
      const event: ConversationEvent = kind === 0 ? { type: "turn.started", turnId, purpose: "person_turn" }
        : kind === 1 ? { type: "tool.started", turnId, callId: `c${r.int(4)}`, tool: "x" }
        : kind === 2 ? { type: "tool.finished", turnId, callId: `c${r.int(4)}`, ok: true }
        : kind === 3 ? { type: "question.opened", turnId, questionId: `q${r.int(4)}` }
        : kind === 4 ? { type: "question.answered", questionId: `q${r.int(4)}`, status: "answered" }
        : { type: "turn.settled", turnId, outcome: { kind: "failed", failure: "restart", detail: "x" } };
      if (kind === 0) turns.push(turnId);
      log.append("w", event);
      if (r.int(12) === 0) {
        // The file is damaged the way a crash or a careless edit damages it, then the log is opened again.
        const text = fs.files.get("/l.ndjson")!;
        const how = r.int(4);
        const before = log.state();
        fs.files.set("/l.ndjson", how === 0 ? text.slice(0, Math.max(0, text.length - 1 - r.int(40))) : how === 1 ? text + '{"type":"turn.started","seq":' : how === 2 ? text + "not json\n" : text + '{"seq":"x"}\n{"type":"nope","seq":99999}\n');
        expect(() => { log = open(); }).not.toThrow();
        const after = log.state();
        expect(after.lastSeq).toBeLessThanOrEqual(before.lastSeq);
        // Appending still works, and the sequence stays unbroken.
        const appended = log.append("w", { type: "turn.started", turnId: `r${step}`, purpose: "person_turn" });
        expect(appended.seq).toBe(after.lastSeq + 1);
        turns.push(`r${step}`);
      }
      const state = log.state();
      const events = log.events();
      for (let i = 1; i < events.length; i++) expect(events[i]!.seq).toBe(events[i - 1]!.seq + 1);
      expect(state.lastSeq).toBe(events.at(-1)?.seq ?? state.lastSeq);
      expect(new Set(state.openTurns).size).toBe(state.openTurns.length);
      for (const turn of state.openTurns) expect(state.outcomes[turn], "an open turn has no outcome").toBeUndefined();
    }
    // After a restart nothing is left open.
    log = open();
    log.recover("w");
    expect(log.state()).toMatchObject({ openTurns: [], openQuestions: [] });
  });
});

describe("the usage ledger, whatever its file holds", () => {
  it.each(SEEDS.slice(0, 30))("seed %i: totals are finite and never below what was really recorded, and a cap reached stays reached", (seed) => {
    const r = rng(seed);
    const fs = memoryFs();
    const clock = manualClock();
    const day = new Date(clock.now()).toISOString().slice(0, 10);
    const junk = ["", "{", "[]", "null", "7", '"x"', '{"units":"NaN"}', '{"purpose":"goal_continuation","botId":"b","conversationId":"c","units":-5}', '{"purpose":"goal_continuation","botId":"b","conversationId":"c","units":1e400}', '{"purpose":7,"units":3}', "\u0000\u0001"];
    let real = 0;
    const lines: string[] = [];
    for (let i = 0; i < 40; i++) {
      if (r.int(3) === 0) lines.push(r.pick(junk));
      else { const units = r.int(500); real += units; lines.push(JSON.stringify({ at: 1, purpose: "goal_continuation", botId: "b", conversationId: "c", engine: "e", model: "m", units, inputTokens: units, cachedInputTokens: 0, outputTokens: 0 })); }
    }
    fs.files.set(`/u/${day}.ndjson`, lines.join("\n") + "\n");
    const cap = r.int(12_000);
    const governor = createGovernor({ fs, clock, dir: "/u", caps: () => ({ install: { work: cap, background: 10 } }) });
    const used = governor.status().install.work;
    expect(Number.isFinite(used)).toBe(true);
    expect(used).toBe(real);
    const admission = governor.admit({ purpose: "goal_continuation", botId: "b", conversationId: "c" });
    expect(admission.kind).toBe(real >= cap ? "wait" : "go");
  });
});

describe("a thing's file, whatever it is called and whatever is written in it", () => {
  it.each(SEEDS.slice(0, 30))("seed %i: writes and reads back the same thing, in a file whose name is safe, and never merges two things", (seed) => {
    const r = rng(seed);
    const names = ["Anika Rao", "anika  rao", "अनिका राव", "राज मेहता", "田中太郎", "IT", "Al", "A.B. Corp", "AB Corp", "../../etc/passwd", "name/with/slash", "x".repeat(90), "x".repeat(91), "# heading", "kind: person", "[[Northwind]]", "a,b", "!!!", "ünï"];
    let known: Thing[] = [];
    const files = new Map<string, string>();
    for (let step = 0; step < 40; step++) {
      const result = rememberThing(known, {
        name: r.pick(names),
        ...(r.int(3) ? { kind: r.pick(THING_KINDS) } : {}),
        ...(r.int(2) ? { aliases: Array.from({ length: r.int(3) }, () => r.pick(names)) } : {}),
        ...(r.int(2) ? { summary: r.pick(WORDS) } : {}),
        ...(r.int(2) ? { relates: Array.from({ length: r.int(3) }, () => ({ how: r.pick(["works at", "owns", "", "reports to\nsomeone"]), to: r.pick(names) })) } : {}),
      }, "2026-11-12");
      if (!result.ok) continue;
      const path = thingPath(result.thing.name);
      expect(path).toMatch(/^memory\/thing-[a-z0-9-]{1,64}\.md$/);
      const text = serializeThing(result.thing);
      // Another thing's file is never written over.
      const there = files.get(path);
      if (there) expect(parseThing({ text: there })!.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()).toBe(result.thing.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim());
      files.set(path, text);
      known = [...known.filter((thing) => thing.name !== result.thing.name), result.thing];
      const back = parseThing({ text });
      expect(back, `reads back: ${JSON.stringify(result.thing.name)}`).not.toBeNull();
      expect(back!.kind).toBe(result.thing.kind);
      expect(back!.relations.length).toBe(result.thing.relations.length);
    }
    // No name or other name points at two things.
    const claimed = new Map<string, string>();
    const key = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    for (const thing of known) for (const name of [thing.name, ...thing.aliases]) {
      const owner = claimed.get(key(name));
      expect(owner === undefined || owner === thing.name, `${name} names ${owner} and ${thing.name}`).toBe(true);
      claimed.set(key(name), thing.name);
    }
  });
});

describe("what a client is sent, whatever the rows hold", () => {
  const ALLOWED = new Set(["id", "at", "from", "text", "activity", "notice", "goal", "objective", "status", "done", "total", "items"]);
  it.each(SEEDS.slice(0, 30))("seed %i: only the fields a client line has, never a field of the row's own, and nothing at all without the right to view", (seed) => {
    const r = rng(seed);
    const lines: HostLine[] = Array.from({ length: 40 }, (_, index) => ({
      id: `m${index}`, at: index, role: r.pick(["user", "bot"] as const), kind: r.pick(["text", "activity", "goal.run", "digest", "options", "secret", ""]),
      ...(r.int(2) ? { text: r.pick(WORDS) } : {}), ...(r.int(3) === 0 ? { via: r.pick(["client", "api", "call"]) } : {}), ...(r.int(3) === 0 ? { toolName: r.pick(WORDS) } : {}), ...(r.int(5) === 0 ? { failed: true } : {}),
      ...(r.int(4) === 0 ? { goal: { objective: r.pick(WORDS), status: "working", done: r.int(3), total: r.int(5), items: [{ text: r.pick(WORDS), status: "open", secretField: "LEAK" } as never] } } : {}),
      costUsd: 1.5, model: "LEAK", input: "LEAK", output: "LEAK", digest: "LEAK",
    } as HostLine));
    for (const can of [{ view: true, comment: false, chat: false }, { view: true, comment: false, chat: true }, { view: false, comment: true, chat: false }]) {
      for (const showToolActivity of [false, true]) {
        const sent = projectForClient(lines, { can, showToolActivity });
        if (!can.view) { expect(sent).toEqual([]); continue; }
        const seen = new Set<string>();
        const walk = (value: unknown) => {
          if (Array.isArray(value)) value.forEach(walk);
          else if (value && typeof value === "object") for (const [field, inner] of Object.entries(value)) { seen.add(field); walk(inner); }
        };
        walk(sent);
        expect([...seen].filter((field) => !ALLOWED.has(field))).toEqual([]);
        expect(JSON.stringify(sent)).not.toContain("LEAK");
        if (!showToolActivity) expect(sent.some((line) => "activity" in line)).toBe(false);
        expect(new Set(sent.map((line) => line.id)).size).toBe(sent.length);
      }
    }
  });
});
