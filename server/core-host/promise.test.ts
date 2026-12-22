// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { CARRY_ON_NUDGE, PROMISE_NUDGE } from "../../core/turn/promise.ts";
import { BUSY_RETRIES, createCoreHost, type CoreHostDeps, type HostEvent } from "./host.ts";

const BOT = "bot-1";
const THREAD = "thread-1";
const PROMISE = "On it. I'll put the report together and send it over shortly.";

function world(overrides: Partial<CoreHostDeps> = {}) {
  let n = 0;
  const fs = memoryFs();
  const w = { started: [] as { text: string; threadId: string }[], timers: [] as (() => void)[], busy: false, failStart: null as string | null, logged: [] as string[] };
  const host = createCoreHost({
    dataDir: "/data", fs, clock: manualClock(), newId: () => `id${++n}`,
    knows: (botId) => botId === BOT,
    canStart: () => !w.busy,
    startTurn: async (_botId, text, opts) => {
      if (w.failStart) throw new Error(w.failStart);
      w.started.push({ text, threadId: opts.threadId });
    },
    caps: () => ({ install: { work: 1_000_000, background: 1_000 } }),
    schedule: (run) => void w.timers.push(run),
    log: (line) => void w.logged.push(line),
    ...overrides,
  });
  const emit = (event: HostEvent, botId = BOT) => host.onEvent(event, botId);
  /** One whole turn as an engine reports it: the tools it called by name, then what it said. */
  const turn = (id: string, script: { tools?: string[]; says?: string[]; ok?: boolean; botId?: string } = {}) => {
    emit({ type: "turn.started", threadId: THREAD, turnId: id }, script.botId);
    (script.tools ?? ["Read"]).forEach((title, index) => {
      emit({ type: "item.started", threadId: THREAD, turnId: id, itemId: `${id}-c${index}`, itemType: "tool", title }, script.botId);
      emit({ type: "item.completed", threadId: THREAD, turnId: id, itemId: `${id}-c${index}`, itemType: "tool", ok: true }, script.botId);
    });
    for (const text of script.says ?? [PROMISE]) emit({ type: "item.completed", threadId: THREAD, turnId: id, itemType: "assistant_text", text }, script.botId);
    emit({ type: "turn.completed", threadId: THREAD, turnId: id, ok: script.ok ?? true, stopReason: null, usage: { input: 1_000, output: 100, cachedInput: 800 } }, script.botId);
  };
  const flush = () => { while (w.timers.length) w.timers.shift()!(); };
  const events = () => (fs.readText(`/data/core/conversations/${THREAD}/events.ndjson`) ?? "").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { type: string; [key: string]: unknown });
  return Object.assign(w, { host, emit, turn, flush, events });
}

describe("a reply that promises later work, with nothing arranged to keep it", () => {
  it("is marked on the turn, and the bot is told once to do the work or arrange it", () => {
    const w = world();
    w.turn("t1");
    expect(w.events().filter((event) => event.type === "turn.promised")).toEqual([expect.objectContaining({ turnId: "t1" })]);
    w.flush();
    expect(w.started).toEqual([{ text: PROMISE_NUDGE, threadId: THREAD }]);
    // The step that follows is the host's own; it is never held to a promise in its turn, whatever it says.
    w.turn("t2");
    w.flush();
    expect(w.started).toHaveLength(1);
    expect(w.events().filter((event) => event.type === "turn.promised")).toHaveLength(1);
    expect(w.events().find((event) => event.type === "turn.started" && event.turnId === "t2")).toMatchObject({ purpose: "promise_nudge" });
    // The person's next turn is read afresh.
    w.turn("t3");
    w.flush();
    expect(w.started).toHaveLength(2);
  });

  it("counts the step it costs against the work budget, under its own purpose", () => {
    const w = world();
    w.turn("t1");
    w.flush();
    expect(w.host.governor.status().install.work).toBe(0);
    w.turn("t2", { says: ["Here is the report: revenue rose 4%."] });
    expect(w.host.governor.status().install.work).toBe(200 + 80 + 100);
  });

  it.each([
    ["the reply is an answer", { says: ["Done. The report is attached."] }],
    ["the promise waits on the person", { says: ["I'll send it once you confirm the address."] }],
    ["the turn said a lot before it", { says: ["Here is what I found. ".repeat(30), PROMISE] }],
    ["a wait was set in the turn", { tools: ["Read", "mcp__agents__wait_until"] }],
    ["a routine was set in the turn", { tools: ["mcp__agents__trigger"] }],
    ["the work was handed to a teammate", { tools: ["mcp__agents__coordinate_bots"] }],
    ["the turn failed", { ok: false }],
    ["the turn said nothing", { says: [] }],
    ["the bot is not one it knows", { botId: "other-bot" }],
  ])("does nothing when %s", (_why, script) => {
    const w = world();
    w.turn("t1", script);
    w.flush();
    expect(w.started).toEqual([]);
    expect(w.events().filter((event) => event.type === "turn.promised")).toEqual([]);
  });

  it("reads only the last thing the turn said", () => {
    const w = world();
    w.turn("t1", { says: ["I'll get back to you shortly.", "Here it is: 42."] });
    w.flush();
    expect(w.started).toEqual([]);
    w.turn("t2", { says: ["Looking.", PROMISE] });
    w.flush();
    expect(w.started).toHaveLength(1);
  });

  it("leaves a goal to its own loop: a promise inside a goal is the goal's next step, not a reminder", () => {
    const w = world();
    w.emit({ type: "turn.started", threadId: THREAD, turnId: "t1" });
    w.host.goalTool(BOT, THREAD, "goal_open", { objective: "Report", done_when: "sent", items: ["write it"] });
    w.emit({ type: "item.completed", threadId: THREAD, turnId: "t1", itemType: "assistant_text", text: PROMISE });
    w.emit({ type: "turn.completed", threadId: THREAD, turnId: "t1", ok: true, stopReason: null });
    w.flush();
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.text).toContain("Goal continues.");
    expect(w.events().filter((event) => event.type === "turn.promised")).toEqual([]);
  });

  it("leaves a goal the person paused where they left it: Resume is theirs, not a reminder's", () => {
    const w = world();
    w.emit({ type: "turn.started", threadId: THREAD, turnId: "t1" });
    w.host.goalTool(BOT, THREAD, "goal_open", { objective: "Report", done_when: "sent", items: ["write it"] });
    w.emit({ type: "item.completed", threadId: THREAD, turnId: "t1", itemType: "assistant_text", text: "Starting." });
    w.emit({ type: "turn.completed", threadId: THREAD, turnId: "t1", ok: true, stopReason: null });
    expect(w.host.person(w.host.goals.latest(THREAD)!.id, "pause")).toMatchObject({ ok: true });
    w.flush();
    w.started.length = 0;
    w.turn("t2");
    w.flush();
    expect(w.started).toEqual([]);
    expect(w.events().filter((event) => event.type === "turn.promised")).toEqual([]);
  });

  it("is never followed up in a conversation someone outside was given", () => {
    const w = world({ mayNudge: () => false });
    w.turn("t1");
    w.flush();
    expect(w.started).toEqual([]);
    const client = world();
    const admitted = client.host.admitClientTurn(BOT, THREAD);
    expect(admitted.ok).toBe(true);
    client.turn("t1");
    client.flush();
    expect(client.started).toEqual([]);
  });

  it("marks the turn but starts nothing when the day's work budget is spent, and says so in the log", () => {
    const w = world({ caps: () => ({ install: { work: 0, background: 0 } }) });
    w.turn("t1");
    w.flush();
    expect(w.events().filter((event) => event.type === "turn.promised")).toHaveLength(1);
    expect(w.started).toEqual([]);
    expect(w.logged.join("\n")).toContain("was not followed up");
  });

  it("gives way when the person writes again before the reminder goes out", () => {
    const w = world();
    w.turn("t1");
    w.busy = true;
    w.timers.shift()!();
    expect(w.started).toEqual([]);
    // The person's next message starts a turn of its own, with a plain answer this time.
    w.turn("t2", { says: ["Here it is: 42."] });
    w.busy = false;
    w.flush();
    expect(w.started).toEqual([]);
    expect(w.host.governor.status().install.work).toBe(0);
  });

  it("waits for a busy conversation, and lets the reminder go if it stays busy, holding nothing back", () => {
    const w = world();
    w.turn("t1");
    w.busy = true;
    w.timers.shift()!();
    w.busy = false;
    w.flush();
    expect(w.started).toHaveLength(1);

    const stuck = world();
    stuck.turn("t1");
    stuck.busy = true;
    for (let i = 0; i <= BUSY_RETRIES; i++) stuck.timers.shift()!();
    expect(stuck.timers).toHaveLength(0);
    expect(stuck.started).toEqual([]);
    // Nothing is left held: a goal opened next continues as it always does.
    stuck.busy = false;
    stuck.emit({ type: "turn.started", threadId: THREAD, turnId: "t2" });
    stuck.host.goalTool(BOT, THREAD, "goal_open", { objective: "Report", done_when: "sent", items: ["write it"] });
    stuck.emit({ type: "item.completed", threadId: THREAD, turnId: "t2", itemType: "assistant_text", text: "Starting." });
    stuck.emit({ type: "turn.completed", threadId: THREAD, turnId: "t2", ok: true, stopReason: null });
    stuck.flush();
    expect(stuck.started).toHaveLength(1);
    expect(stuck.started[0]!.text).toContain("Goal continues.");
  });

  it("a reminder that cannot start is logged and leaves the conversation free", async () => {
    const w = world();
    w.failStart = "engine away";
    w.turn("t1");
    w.flush();
    await Promise.resolve();
    await Promise.resolve();
    expect(w.logged.join("\n")).toContain("could not be followed up: engine away");
    w.failStart = null;
    w.turn("t2");
    w.flush();
    expect(w.started).toEqual([{ text: PROMISE_NUDGE, threadId: THREAD }]);
  });
});

describe("a reply with nothing arranged, after the person said they would not write again", () => {
  const LEAVING = "For each number 1 to 6 make a file. Do exactly one number in each reply. I will not write again, so carry on by yourself.";
  const ask = (w: ReturnType<typeof world>, message: string) => void w.host.recompose([{ id: "persona", label: "Identity", text: "You are Sprout." }], THREAD, { botId: BOT, message });

  it("is followed up once, with the words that say to open a goal for what is left", () => {
    const w = world();
    ask(w, LEAVING);
    w.turn("t1", { tools: ["Write", "Read"], says: ["Done: check-1.txt contains 1, confirmed by reading it back."] });
    w.flush();
    expect(w.started).toEqual([{ text: CARRY_ON_NUDGE, threadId: THREAD }]);
    ask(w, CARRY_ON_NUDGE);
    w.turn("t2", { says: ["All six are done."] });
    w.flush();
    expect(w.started).toHaveLength(1);
  });

  it("is left alone when the bot opened a goal, and when the person said no such thing", () => {
    const opened = world();
    ask(opened, LEAVING);
    opened.turn("t1", { tools: ["mcp__perseva__goal_open", "Write"], says: ["Done: check-1.txt contains 1."] });
    opened.flush();
    expect(opened.started).toEqual([]);

    const ordinary = world();
    ask(ordinary, "Make check-1.txt holding 1 and read it back.");
    ordinary.turn("t1", { tools: ["Write", "Read"], says: ["Done: check-1.txt contains 1."] });
    ordinary.flush();
    expect(ordinary.started).toEqual([]);
  });

  it("is read from the latest message only: an ordinary message after it is held to nothing", () => {
    const w = world();
    ask(w, LEAVING);
    ask(w, "Thanks. What is in check-1.txt?");
    w.turn("t1", { says: ["It holds 1."] });
    w.flush();
    expect(w.started).toEqual([]);
  });
});
