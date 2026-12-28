// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import type { EngineUsage } from "../ports.ts";
import { manualClock, memoryFs } from "../testing/memory-ports.ts";
import {
  capUnits, classOf, createGovernor, dayStartOf, LIMIT_PAUSE_MAX_MS, LIMIT_PAUSE_MS, PURPOSES,
  type Admission, type AdmissionRequest, type GovernorCaps, type Purpose,
} from "./governor.ts";

const ENGINE = { name: "claude", model: "m" };
const use = (tokens: number): EngineUsage => ({ inputTokens: tokens, cachedInputTokens: 0, outputTokens: 0 });

function setup(caps: GovernorCaps = { install: { work: 1_000, background: 200 } }, dayOffsetMinutes = 0) {
  const fs = memoryFs();
  const clock = manualClock();
  let current = caps;
  const open = () => createGovernor({ fs, clock, dir: "usage", caps: () => current, dayOffsetMinutes });
  return { fs, clock, open, governor: open(), setCaps: (next: GovernorCaps) => { current = next; } };
}

const ask = (purpose: Purpose, extra: Partial<AdmissionRequest> = {}): AdmissionRequest => ({ purpose, botId: "b1", conversationId: "c1", ...extra });

function spend(governor: ReturnType<typeof setup>["governor"], purpose: Purpose, tokens: number, extra: Partial<AdmissionRequest> = {}) {
  const admission = governor.admit(ask(purpose, extra));
  if (admission.kind !== "go") throw new Error(`not admitted: ${admission.reason}`);
  return governor.record(admission.token, use(tokens), ENGINE);
}

const reason = (admission: Admission) => (admission.kind === "go" ? "go" : admission.reason);

describe("classes", () => {
  it("puts every purpose in exactly one class", () => {
    const classes = PURPOSES.map(classOf);
    expect(classes.filter((kind) => kind === "foreground")).toHaveLength(1);
    expect(classOf("person_turn")).toBe("foreground");
    expect(classOf("goal_continuation")).toBe("work");
    expect(classOf("client_turn")).toBe("work");
    expect(classOf("compaction")).toBe("work");
    expect(classOf("memory_capture")).toBe("background");
    expect(classOf("keep_warm")).toBe("background");
    expect(classOf("ask_memory")).toBe("background");
  });

  it("counts cached input at a tenth", () => {
    expect(capUnits({ inputTokens: 1_000, cachedInputTokens: 900, outputTokens: 50 })).toBe(100 + 90 + 50);
    expect(capUnits({ inputTokens: 100, cachedInputTokens: 500, outputTokens: 0 })).toBe(50);
  });
});

describe("admission", () => {
  it("never blocks the person's own turn, whatever has been spent", () => {
    const { governor } = setup({ install: { work: 10, background: 10 } });
    spend(governor, "goal_continuation", 5_000);
    spend(governor, "person_turn", 50_000);
    expect(governor.admit(ask("person_turn", { allowanceUsed: 0.99 })).kind).toBe("go");
    governor.noteLimitError();
    expect(governor.admit(ask("person_turn")).kind).toBe("go");
  });

  it("pauses work at the install cap and leaves the person unaffected", () => {
    const { governor, clock } = setup();
    spend(governor, "goal_continuation", 999);
    expect(governor.admit(ask("goal_continuation")).kind).toBe("go");
    spend(governor, "goal_continuation", 1);
    const refused = governor.admit(ask("goal_continuation"));
    expect(refused).toMatchObject({ kind: "wait", reason: "install-cap", until: dayStartOf(clock.now()) + 86_400_000 });
    expect(governor.admit(ask("person_turn")).kind).toBe("go");
  });

  it("stops background first: its own smaller cap, with work still running", () => {
    const { governor } = setup();
    spend(governor, "memory_capture", 200);
    expect(reason(governor.admit(ask("skill_review")))).toBe("install-cap");
    expect(governor.admit(ask("goal_continuation")).kind).toBe("go");
  });

  it("counts a scheduled run it did not start, and never refuses it", () => {
    const { governor } = setup();
    spend(governor, "goal_continuation", 1_000);
    expect(reason(governor.admit(ask("goal_continuation")))).toBe("install-cap");
    governor.record(governor.observe(ask("routine")), use(300), ENGINE);
    expect(governor.status().install.work).toBe(1_300);
  });

  it("the person's turns do not count against work or background", () => {
    const { governor } = setup();
    spend(governor, "person_turn", 100_000);
    expect(governor.admit(ask("goal_continuation")).kind).toBe("go");
    expect(governor.status().install).toMatchObject({ foreground: 100_000, work: 0, background: 0 });
  });

  it("applies a per-bot cap, by default a share of the install's", () => {
    const { governor } = setup({ install: { work: 1_000, background: 200 }, defaultBotShare: 0.5 });
    spend(governor, "goal_continuation", 500);
    expect(reason(governor.admit(ask("goal_continuation")))).toBe("bot-cap");
    expect(governor.admit(ask("goal_continuation", { botId: "b2" })).kind).toBe("go");
  });

  it("uses a bot's own caps when it has them", () => {
    const { governor } = setup({ install: { work: 1_000, background: 200 }, bots: { b1: { work: 50, background: 0 } } });
    expect(reason(governor.admit(ask("memory_capture")))).toBe("bot-cap");
    spend(governor, "routine", 50);
    expect(reason(governor.admit(ask("routine")))).toBe("bot-cap");
  });

  it("caps client turns per room and names that cap", () => {
    const { governor } = setup({ install: { work: 10_000, background: 200 }, defaultClientRoom: 100, clientRooms: { vip: 300 } });
    spend(governor, "client_turn", 100, { conversationId: "room-a" });
    expect(reason(governor.admit(ask("client_turn", { conversationId: "room-a" })))).toBe("client-room-cap");
    expect(governor.admit(ask("client_turn", { conversationId: "room-b" })).kind).toBe("go");
    spend(governor, "client_turn", 250, { conversationId: "vip" });
    expect(governor.admit(ask("client_turn", { conversationId: "vip" })).kind).toBe("go");
    expect(governor.admit(ask("goal_continuation", { conversationId: "room-a" })).kind).toBe("go");
  });

  it("on a subscription, stops background at 70% of the allowance and work at 90%", () => {
    const { governor } = setup();
    expect(governor.admit(ask("memory_capture", { allowanceUsed: 0.69 })).kind).toBe("go");
    expect(governor.admit(ask("memory_capture", { allowanceUsed: 0.7 }))).toMatchObject({ kind: "stop", reason: "allowance" });
    expect(governor.admit(ask("goal_continuation", { allowanceUsed: 0.89 })).kind).toBe("go");
    expect(governor.admit(ask("goal_continuation", { allowanceUsed: 0.9 }))).toMatchObject({ kind: "stop", reason: "allowance" });
  });

  it("every refusal says which cap in words", () => {
    const { governor } = setup({ install: { work: 0, background: 0 } });
    for (const purpose of PURPOSES.filter((p) => p !== "person_turn")) {
      const refused = governor.admit(ask(purpose));
      expect(refused.kind).not.toBe("go");
      if (refused.kind !== "go") expect(refused.detail.length).toBeGreaterThan(10);
    }
  });

  it("raising a cap admits again at once", () => {
    const { governor, setCaps } = setup();
    spend(governor, "goal_continuation", 1_000);
    expect(governor.admit(ask("goal_continuation")).kind).toBe("wait");
    setCaps({ install: { work: 5_000, background: 200 } });
    expect(governor.admit(ask("goal_continuation")).kind).toBe("go");
  });
});

describe("tokens", () => {
  it("a token records once", () => {
    const { governor } = setup();
    const admission = governor.admit(ask("goal_continuation"));
    if (admission.kind !== "go") throw new Error("expected go");
    governor.record(admission.token, use(10), ENGINE);
    expect(() => governor.record(admission.token, use(10), ENGINE)).toThrow("already used");
    expect(governor.status().install.work).toBe(10);
  });

  it("refuses a token it never gave", () => {
    const { governor } = setup();
    const forged = { id: 1, purpose: "goal_continuation" as const, botId: "b1", conversationId: "c1" };
    expect(() => governor.record(forged, use(10), ENGINE)).toThrow();
    const real = governor.admit(ask("goal_continuation"));
    if (real.kind !== "go") throw new Error("expected go");
    expect(() => governor.record({ ...real.token }, use(10), ENGINE)).toThrow();
  });

  it("a cancelled admission cannot record", () => {
    const { governor } = setup();
    const admission = governor.admit(ask("routine"));
    if (admission.kind !== "go") throw new Error("expected go");
    governor.cancel(admission.token);
    expect(() => governor.record(admission.token, use(1), ENGINE)).toThrow();
  });
});

describe("provider limit errors", () => {
  it("pause background for 15 minutes, doubling to an hour, and never touch work", () => {
    const { governor, clock } = setup();
    governor.noteLimitError();
    expect(governor.admit(ask("skill_review"))).toMatchObject({ kind: "wait", reason: "limit-pause", until: clock.now() + LIMIT_PAUSE_MS });
    expect(governor.admit(ask("goal_continuation")).kind).toBe("go");
    clock.advance(LIMIT_PAUSE_MS - 1);
    governor.noteLimitError();
    expect(governor.status().backgroundPausedUntil).toBe(clock.now() + 2 * LIMIT_PAUSE_MS);
    governor.noteLimitError();
    governor.noteLimitError();
    expect(governor.status().backgroundPausedUntil).toBe(clock.now() + LIMIT_PAUSE_MAX_MS);
  });

  it("lift on schedule, and a background call that succeeds resets the length", () => {
    const { governor, clock } = setup();
    governor.noteLimitError();
    governor.noteLimitError();
    clock.advance(2 * LIMIT_PAUSE_MS);
    expect(governor.status().backgroundPausedUntil).toBeNull();
    spend(governor, "memory_capture", 1);
    governor.noteLimitError();
    expect(governor.status().backgroundPausedUntil).toBe(clock.now() + LIMIT_PAUSE_MS);
  });

  it("an error after the pause ended starts again at the length it had reached", () => {
    const { governor, clock } = setup();
    governor.noteLimitError();
    governor.noteLimitError();
    clock.advance(3 * LIMIT_PAUSE_MS);
    governor.noteLimitError();
    expect(governor.status().backgroundPausedUntil).toBe(clock.now() + 2 * LIMIT_PAUSE_MS);
  });
});

describe("the ledger", () => {
  it("matches what the engine reported over 200 calls", () => {
    const { governor } = setup({ install: { work: 1e9, background: 1e9 } });
    let expected = 0;
    for (let i = 0; i < 200; i++) {
      const usage = { inputTokens: 100 + i, cachedInputTokens: i % 50, outputTokens: i };
      const admission = governor.admit(ask(i % 3 === 0 ? "memory_capture" : "goal_continuation"));
      if (admission.kind !== "go") throw new Error("expected go");
      expected += governor.record(admission.token, usage, ENGINE).units;
    }
    const status = governor.status();
    expect(status.install.work + status.install.background).toBe(expected);
  });

  it("survives a restart: today's totals are read back", () => {
    const { governor, open } = setup();
    spend(governor, "goal_continuation", 700);
    spend(governor, "memory_capture", 200);
    const restarted = open();
    expect(restarted.status().install).toMatchObject({ work: 700, background: 200 });
    expect(reason(restarted.admit(ask("skill_review")))).toBe("install-cap");
  });

  it("starts a new day at the owner's midnight and admits again", () => {
    const { governor, clock, fs } = setup({ install: { work: 100, background: 100 } }, 330);
    clock.set(Date.UTC(2026, 10, 11, 18, 0));
    spend(governor, "goal_continuation", 100);
    expect(governor.admit(ask("goal_continuation"))).toMatchObject({ kind: "wait", until: Date.UTC(2026, 10, 11, 18, 30) });
    clock.set(Date.UTC(2026, 10, 11, 18, 30));
    expect(governor.admit(ask("goal_continuation")).kind).toBe("go");
    expect(governor.status().install.work).toBe(0);
    expect([...fs.files.keys()]).toEqual(["usage/2026-11-11.ndjson"]);
    spend(governor, "goal_continuation", 1);
    expect([...fs.files.keys()]).toEqual(["usage/2026-11-11.ndjson", "usage/2026-11-12.ndjson"]);
  });

  it("one unreadable line loses one call, not the day", () => {
    const { governor, fs, open } = setup();
    spend(governor, "goal_continuation", 300);
    const path = [...fs.files.keys()][0]!;
    fs.files.set(path, fs.files.get(path)! + "{broken\n");
    spend(governor, "goal_continuation", 100);
    expect(open().status().install.work).toBe(400);
  });

  it("says when a figure is an estimate", () => {
    const { governor } = setup();
    const admission = governor.admit(ask("routine"));
    if (admission.kind !== "go") throw new Error("expected go");
    governor.record(admission.token, { ...use(10), estimated: true }, ENGINE);
    expect(governor.status().estimated).toBe(true);
  });

  it("a ledger write that fails does not count the call and keeps the token usable", () => {
    const { governor, fs } = setup();
    const admission = governor.admit(ask("routine"));
    if (admission.kind !== "go") throw new Error("expected go");
    fs.failNextWrite();
    expect(() => governor.record(admission.token, use(10), ENGINE)).toThrow("write failed");
    expect(governor.status().install.work).toBe(0);
    expect(governor.record(admission.token, use(10), ENGINE).units).toBe(10);
    expect(governor.status().install.work).toBe(10);
  });
});

describe("dayStartOf", () => {
  it("finds midnight for the owner's offset", () => {
    expect(dayStartOf(Date.UTC(2026, 10, 11, 9, 0))).toBe(Date.UTC(2026, 10, 11));
    expect(dayStartOf(Date.UTC(2026, 10, 11, 17, 0), 330)).toBe(Date.UTC(2026, 10, 10, 18, 30));
    expect(dayStartOf(Date.UTC(2026, 10, 11, 19, 0), 330)).toBe(Date.UTC(2026, 10, 11, 18, 30));
    expect(dayStartOf(Date.UTC(2026, 10, 11, 3, 0), -300)).toBe(Date.UTC(2026, 10, 10, 5, 0));
  });

  it("a ledger line that parses but is not a record loses nothing but itself: the caps still bind", () => {
    const fs = memoryFs();
    const clock = manualClock();
    const day = new Date(clock.now()).toISOString().slice(0, 10);
    const good = { at: 1, purpose: "goal_continuation", botId: "b", conversationId: "c", engine: "e", model: "m", units: 10, inputTokens: 10, cachedInputTokens: 0, outputTokens: 0 };
    fs.files.set(`/u/${day}.ndjson`, ['{"purpose":"goal_continuation","botId":"b"}', "[]", "null", '{"purpose":"goal_continuation","botId":"b","conversationId":"c","units":"many"}', JSON.stringify(good)].join("\n") + "\n");
    const governor = createGovernor({ fs, clock, dir: "/u", caps: () => ({ install: { work: 10, background: 10 } }) });
    expect(governor.status().install.work).toBe(10);
    expect(governor.admit({ purpose: "goal_continuation", botId: "b", conversationId: "c" })).toMatchObject({ kind: "wait", reason: "install-cap" });
  });
});
