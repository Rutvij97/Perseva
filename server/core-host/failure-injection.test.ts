// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import type { HostLine } from "../../core/access/view.ts";
import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { createClients } from "./clients.ts";
import { createCoreHost, type HostEvent } from "./host.ts";

/** A disk that refuses the next writes to paths ending in what a test names. */
function flaky() {
  const inner = memoryFs();
  const failing = new Map<string, number>();
  const guard = (path: string) => {
    for (const [part, left] of failing) {
      if (!path.includes(part) || left <= 0) continue;
      failing.set(part, left - 1);
      throw new Error(`disk full writing ${part}`);
    }
  };
  const fs = { ...inner, writeAtomic: (path: string, content: string) => { guard(path); inner.writeAtomic(path, content); }, appendText: (path: string, content: string) => { guard(path); inner.appendText(path, content); } };
  return { fs: fs as ReturnType<typeof memoryFs>, fail: (part: string, times = 1) => void failing.set(part, times) };
}

const BOT = "b1";
const THREAD = "t1";
const FILES = ["goals.json", "events.ndjson", "/usage/", "short-term.json", "notes-archive.ndjson"];
const MOMENTS = ["while the goal opens", "while an item is marked done", "while a turn settles", "while the goal finishes"] as const;

function goalWorld() {
  const disk = flaky();
  let n = 0;
  const started: string[] = [];
  const timers: (() => void)[] = [];
  const logged: string[] = [];
  const host = createCoreHost({
    dataDir: "/data", fs: disk.fs, clock: manualClock(), newId: () => `id${++n}`,
    knows: () => true, canStart: () => true, startTurn: async (_bot, text) => void started.push(text),
    caps: () => ({ install: { work: 10_000_000, background: 1_000 } }), schedule: (run) => void timers.push(run), log: (line) => void logged.push(line),
  });
  const emit = (event: HostEvent) => host.onEvent(event, BOT);
  let turns = 0;
  /** One turn as an engine reports it; `work` is what the bot's tool calls do, and may be refused or fail. */
  const turn = (work: () => void, during?: () => void) => {
    const id = `turn-${++turns}`;
    emit({ type: "turn.started", threadId: THREAD, turnId: id });
    emit({ type: "item.started", threadId: THREAD, turnId: id, itemId: `${id}-c`, itemType: "tool", title: "tool" });
    try { work(); } catch { /* a tool call that throws is an error result to the bot */ }
    emit({ type: "item.completed", threadId: THREAD, turnId: id, itemId: `${id}-c`, itemType: "tool", ok: true });
    emit({ type: "item.completed", threadId: THREAD, turnId: id, itemType: "assistant_text", text: `reply ${id}` });
    during?.();
    emit({ type: "turn.completed", threadId: THREAD, turnId: id, ok: true, stopReason: null, usage: { input: 100, output: 10 } });
    while (timers.length) timers.shift()!();
  };
  return { host, disk, started, turn, logged, flush: () => { while (timers.length) timers.shift()!(); } };
}

describe("a goal when a write fails, for every file and every moment", () => {
  for (const file of FILES) {
    for (const moment of MOMENTS) {
      it(`${file} ${moment}: the goal ends done or says why it stopped, and never sits working with nothing running`, () => {
        const w = goalWorld();
        const tool = (name: string, input: unknown) => w.host.tool(BOT, THREAD, name, input);
        const current = () => w.host.goals.current(THREAD);
        const next = () => current()?.items.find((item) => item.status === "open");
        const fail = (at: (typeof MOMENTS)[number]) => { if (at === moment) w.disk.fail(file, 1); };

        fail("while the goal opens");
        w.turn(() => { tool("note", { kind: "decision", text: "Use the audited figures" }); tool("goal_open", { objective: "Three steps", done_when: "all done", items: ["a", "b", "c"] }); });
        // The opening itself may have been refused by the failed write; the bot tries again, as it would on an error result.
        if (!current()) w.turn(() => void tool("goal_open", { objective: "Three steps", done_when: "all done", items: ["a", "b", "c"] }));
        expect(current(), "a goal is open").toBeDefined();

        let resumes = 0;
        let failedItem = false;
        let failedSettle = false;
        let failedFinish = false;
        for (let step = 0; step < 30 && current(); step++) {
          const goal = current()!;
          if (goal.status === "paused") {
            // The card says why, and Resume is what the person does about it.
            expect(goal.pauseWhy?.code, "a pause carries its reason").toBeTruthy();
            expect(w.host.person(goal.id, "resume")).toMatchObject({ ok: true });
            resumes += 1;
            w.flush();
            continue;
          }
          const startedBefore = w.started.length;
          const open = next();
          if (open) {
            if (!failedItem) { fail("while an item is marked done"); failedItem = true; }
            w.turn(() => void tool("goal_items", { update: [{ id: open.id, status: "done" }] }), () => { if (!failedSettle) { fail("while a turn settles"); failedSettle = true; } });
          } else {
            if (!failedFinish) { fail("while the goal finishes"); failedFinish = true; }
            w.turn(() => void tool("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "all three done" }));
          }
          const after = current();
          // Still open and not paused: then the next step was asked of the engine. That is the whole property.
          if (after && after.status === "active") expect(w.started.length, `step ${step}: an active goal has its next step started`).toBeGreaterThan(startedBefore);
        }
        const last = w.host.goals.latest(THREAD)!;
        expect(last.status, w.logged.join(" | ")).toBe("completed");
        expect(last.items.map((item) => item.status)).toEqual(["done", "done", "done"]);
        expect(resumes, "one failed write costs at most one Resume").toBeLessThanOrEqual(1);
      });
    }
  }
});

describe("client access when a write fails", () => {
  function clientWorld() {
    const disk = flaky();
    const lines = new Map<string, HostLine[]>([["report", [{ id: "r1", at: 1, role: "bot", kind: "text", text: "March summary" }]]]);
    const sent: string[] = [];
    const clients = createClients({
      dataDir: "/data", fs: disk.fs, clock: manualClock(),
      bot: (id) => (id === "b1" ? { id, name: "Sprout" } : null),
      conversation: (_botId, threadId) => (lines.has(threadId) ? { title: threadId, room: threadId.startsWith("room") } : undefined),
      openRoom: () => { const id = `room-${lines.size}`; lines.set(id, []); return id; },
      lines: (threadId) => lines.get(threadId) ?? [],
      busy: () => false,
      send: async (_botId, _threadId, text) => void sent.push(text),
      engine: () => ({ confines: true, billing: "metered" }),
      anyEngine: () => false,
      linkBase: () => "https://desk.example.test",
      settings: () => ({ anyEngine: false, roomUnitsPerDay: 1 }),
      saveSettings: () => {},
      admit: () => ({ ok: true, release: () => {} }),
    });
    const owner = async (method: string, path: string, body?: unknown) => (await clients.owner(method, path, body ?? null))!;
    return { clients, owner, disk, sent, lines };
  }

  it("an invitation that could not be saved invites nobody, and can be made again", async () => {
    const w = clientWorld();
    w.disk.fail("clients.json");
    await expect(w.owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", conversationId: "report", choice: "view" })).rejects.toThrow("disk full");
    expect((await w.owner("GET", "")).body).toEqual({ people: [] });
    expect((await w.owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", conversationId: "report", choice: "view" })).status).toBe(201);
  });

  it("a link whose sign-in could not be saved is not used up: the client tries again and gets in", async () => {
    const w = clientWorld();
    const made = (await w.owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", conversationId: "report", choice: "view" })).body as { token: string };
    w.disk.fail("clients.json");
    await expect(w.clients.portal("POST", "/accept", "", { token: made.token })).rejects.toThrow("disk full");
    const again = (await w.clients.portal("POST", "/accept", "", { token: made.token }))!;
    expect(again.status).toBe(200);
    expect((await w.clients.portal("GET", "/shares", (again.body as { session: string }).session, null))!.status).toBe(200);
  });

  it("a note, a change of choice, a revoke and a removal that could not be saved did not happen", async () => {
    const w = clientWorld();
    const made = (await w.owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", conversationId: "report", choice: "view-comment" })).body as { token: string; share: { id: string }; person: { key: string } };
    const session = ((await w.clients.portal("POST", "/accept", "", { token: made.token }))!.body as { session: string }).session;
    const read = async () => (await w.clients.portal("GET", `/shares/${made.share.id}/messages`, session, null))!.status;

    w.disk.fail("clients.json");
    await expect(w.clients.portal("POST", `/shares/${made.share.id}/comments`, session, { text: "lost" })).rejects.toThrow();
    expect(((await w.clients.portal("GET", `/shares/${made.share.id}/comments`, session, null))!.body as { comments: unknown[] }).comments).toEqual([]);

    w.disk.fail("clients.json");
    await expect(w.owner("PATCH", `/shares/${made.share.id}`, { choice: "comment" })).rejects.toThrow();
    expect(await read()).toBe(200);

    w.disk.fail("clients.json");
    await expect(w.owner("DELETE", `/shares/${made.share.id}`)).rejects.toThrow();
    expect(await read()).toBe(200);

    w.disk.fail("clients.json");
    await expect(w.owner("DELETE", `/people/${made.person.key}`)).rejects.toThrow();
    expect(await read()).toBe(200);

    // And each of them works once the disk does.
    expect((await w.owner("DELETE", `/people/${made.person.key}`)).status).toBe(200);
    expect(await read()).toBe(401);
  });

  it("a record that cannot be written never fails what it records", async () => {
    const w = clientWorld();
    w.disk.fail("clients-audit.ndjson", 50);
    const made = await w.owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", choice: "chat" });
    expect(made.status).toBe(201);
    const body = made.body as { token: string; share: { id: string } };
    const session = ((await w.clients.portal("POST", "/accept", "", { token: body.token }))!.body as { session: string }).session;
    expect((await w.clients.portal("POST", `/shares/${body.share.id}/messages`, session, { text: "Hello" }))!.status).toBe(202);
    expect(w.sent).toEqual(["Hello"]);
    expect((await w.owner("GET", "/audit")).body).toEqual({ events: [] });
  });
});
