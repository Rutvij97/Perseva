// Copyright (c) 2026 the Perseva authors.
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";

import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS } from "../routes/table.ts";
import { createGoalCardSink } from "./card.ts";
import { createCoreHost } from "./host.ts";
import { createGoalPersonRoutes } from "./person-routes.ts";

const OWNER = { kind: "loopback", scopes: [] } as unknown as RequestAuth;
const GUEST = { kind: "session", scopes: ["client"] } as unknown as RequestAuth;

function setup() {
  let n = 0;
  const timers: (() => void)[] = [];
  const started: string[] = [];
  const host = createCoreHost({
    dataDir: "/data", fs: memoryFs(), clock: manualClock(), newId: () => `id${++n}`,
    knows: () => true, canStart: () => true, startTurn: async (_bot, text) => void started.push(text),
    caps: () => ({ install: { work: 1_000_000, background: 1_000 } }), schedule: (run) => void timers.push(run),
  });
  host.goalTool("b1", "t1", "goal_open", { objective: "Apply to roles", done_when: "all sent", items: ["one", "two"] });
  const goalId = host.goals.current("t1")!.id;
  const cards = createGoalCardSink({ language: () => "en", bot: (id) => ({ id, name: "Sprout", color: "#123456" }), messagesFor: () => [], append: () => ({ id: "m1" }), patch: () => {} });
  const route = createGoalPersonRoutes({ host, card: cards.card, refusal: (auth, _conversation, change) => (auth === OWNER ? null : change ? "Only the owner can change a goal." : "Only the owner can see a goal.") });
  async function call(method: string, path: string, body?: unknown, auth = OWNER) {
    let answered: { status: number; body: any } | undefined;
    const out = await route({
      req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://localhost${path}`), path, method, auth,
      json: ((_res: ServerResponse, status: number, payload: unknown) => { answered = { status, body: payload }; }) as never,
      readBody: (async () => body ?? null) as never,
    });
    return out === PASS && !answered ? PASS : answered!;
  }
  const flush = () => { while (timers.length) timers.shift()!(); };
  return { host, goalId, call, flush, started };
}

describe("the person's goal routes", () => {
  it("reads the goal as its card", async () => {
    const { goalId, call } = setup();
    expect(await call("GET", `/api/goals/${goalId}`)).toMatchObject({ status: 200, body: { goal: { status: "working", coordinatorName: "Sprout", list: { total: 2, can: { pause: true } } } } });
  });

  it("pauses, resumes (which continues the work) and stops", async () => {
    const { goalId, call, flush, started } = setup();
    expect(await call("POST", `/api/goals/${goalId}/pause`)).toMatchObject({ status: 200, body: { goal: { status: "paused", detail: "Paused by you." } } });
    expect(await call("POST", `/api/goals/${goalId}/pause`)).toMatchObject({ status: 200 });
    expect(await call("POST", `/api/goals/${goalId}/resume`)).toMatchObject({ status: 200, body: { goal: { status: "working" } } });
    flush();
    expect(started).toHaveLength(1);
    expect(await call("POST", `/api/goals/${goalId}/resume`)).toMatchObject({ status: 409, body: { code: "not-paused" } });
    expect(await call("POST", `/api/goals/${goalId}/stop`)).toMatchObject({ status: 200, body: { goal: { status: "stopped" } } });
    expect(await call("POST", `/api/goals/${goalId}/stop`)).toMatchObject({ status: 409, body: { code: "goal-finished" } });
  });

  it("adds and cancels items, and refuses a body that names neither", async () => {
    const { goalId, call } = setup();
    const edited = await call("POST", `/api/goals/${goalId}/items`, { add: ["three"], cancel: ["1"] });
    expect(edited).toMatchObject({ status: 200 });
    expect((edited as { body: any }).body.goal.list.items.map((item: { text: string; status: string }) => `${item.text}:${item.status}`)).toEqual(["one:cancelled", "two:open", "three:open"]);
    expect(await call("POST", `/api/goals/${goalId}/items`, {})).toMatchObject({ status: 400 });
    expect(await call("POST", `/api/goals/${goalId}/items`, { add: "three" })).toMatchObject({ status: 400 });
    expect(await call("POST", `/api/goals/${goalId}/items`, { cancel: ["99"] })).toMatchObject({ status: 400, body: { code: "unknown-item" } });
  });

  it("answers 404 for an unknown goal, 403 for someone who may not, and passes on anything else", async () => {
    const { goalId, call, host } = setup();
    expect(await call("GET", "/api/goals/nope")).toMatchObject({ status: 404 });
    expect(await call("GET", `/api/goals/${goalId}`, undefined, GUEST)).toMatchObject({ status: 403, body: { error: "Only the owner can see a goal." } });
    expect(await call("POST", `/api/goals/${goalId}/stop`, undefined, GUEST)).toMatchObject({ status: 403 });
    expect(host.goals.current("t1")!.status).toBe("active");
    expect(await call("DELETE", `/api/goals/${goalId}`)).toBe(PASS);
    expect(await call("POST", `/api/goals/${goalId}/explode`)).toBe(PASS);
    expect(await call("GET", "/api/bots")).toBe(PASS);
  });
});
