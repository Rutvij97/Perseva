// Copyright (c) 2026 the Perseva authors.
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";

import type { SendNowOutcome } from "../host/read-now.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS } from "../routes/table.ts";
import { createSendNowRoutes } from "./send-now.ts";

const OWNER = { kind: "loopback", scopes: [] } as unknown as RequestAuth;
const OTHER = { kind: "session", scopes: [] } as unknown as RequestAuth;

function setup(options: { unread?: boolean; outcome?: SendNowOutcome } = {}) {
  const stopped: string[] = [];
  const route = createSendNowRoutes({
    sees: (auth, botId, threadId) => auth === OWNER && botId === "b1" && threadId === "t1",
    refusal: (_auth, threadId) => (threadId === "t1" ? null : "not yours"),
    unread: () => options.unread ?? true,
    stopStep: (threadId) => { stopped.push(threadId); return options.outcome ?? "stopped"; },
  });
  async function call(method: string, path: string, body?: unknown, auth = OWNER) {
    let answered: { status: number; body: any } | undefined;
    const out = await route({
      req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://localhost${path}`), path, method, auth,
      json: ((_res: ServerResponse, status: number, payload: unknown) => { answered = { status, body: payload }; }) as never,
      readBody: (async () => body ?? null) as never,
    });
    return out === PASS && !answered ? PASS : answered!;
  }
  return { call, stopped };
}

describe("the person's Send now", () => {
  it("stops the step a waiting message is behind", async () => {
    const { call, stopped } = setup();
    expect(await call("POST", "/api/bots/b1/send-now", { threadId: "t1" })).toEqual({ status: 200, body: { ok: true, stopped: true, outcome: "stopped" } });
    expect(stopped).toEqual(["t1"]);
  });

  it("stops nothing when no message waits behind a running step", async () => {
    const { call, stopped } = setup({ unread: false });
    expect(await call("POST", "/api/bots/b1/send-now", { threadId: "t1" })).toEqual({ status: 200, body: { ok: true, stopped: false, outcome: "read" } });
    expect(stopped).toEqual([]);
  });

  it("says why when the step was not stopped", async () => {
    const { call } = setup({ outcome: "held" });
    expect(await call("POST", "/api/bots/b1/send-now", { threadId: "t1" })).toEqual({ status: 200, body: { ok: true, stopped: false, outcome: "held" } });
  });

  it("answers as if there were no such conversation to a caller who is not shown it, and to a body that names none", async () => {
    const { call, stopped } = setup();
    expect(await call("POST", "/api/bots/b1/send-now", { threadId: "t1" }, OTHER)).toMatchObject({ status: 404 });
    expect(await call("POST", "/api/bots/b2/send-now", { threadId: "t1" })).toMatchObject({ status: 404 });
    expect(await call("POST", "/api/bots/b1/send-now", { threadId: "t2" })).toMatchObject({ status: 404 });
    expect(await call("POST", "/api/bots/b1/send-now", {})).toMatchObject({ status: 404 });
    expect(await call("POST", "/api/bots/b1/send-now", { threadId: 7 })).toMatchObject({ status: 404 });
    expect(await call("POST", "/api/bots/b1/send-now")).toMatchObject({ status: 404 });
    expect(stopped).toEqual([]);
  });

  it("refuses a caller who is shown the conversation and may not write in it", async () => {
    const stopped: string[] = [];
    const route = createSendNowRoutes({ sees: () => true, refusal: () => "You can only change conversations you started.", unread: () => true, stopStep: (threadId) => { stopped.push(threadId); return "stopped"; } });
    let answered: { status: number; body: any } | undefined;
    await route({
      req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL("http://localhost/api/bots/b1/send-now"), path: "/api/bots/b1/send-now", method: "POST", auth: OTHER,
      json: ((_res: ServerResponse, status: number, payload: unknown) => { answered = { status, body: payload }; }) as never,
      readBody: (async () => ({ threadId: "t1" })) as never,
    });
    expect(answered).toEqual({ status: 403, body: { error: "You can only change conversations you started." } });
    expect(stopped).toEqual([]);
  });

  it("leaves every other path and method to the routes after it", async () => {
    const { call } = setup();
    expect(await call("GET", "/api/bots/b1/send-now")).toBe(PASS);
    expect(await call("POST", "/api/bots/b1/send-now/extra", { threadId: "t1" })).toBe(PASS);
    expect(await call("POST", "/api/bots/b1/messages", { threadId: "t1" })).toBe(PASS);
  });
});
