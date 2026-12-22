import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it } from "vitest";

import type { InboxView } from "../../shared/inbox.ts";
import { requiredScope, type RequestAuth } from "../request-auth.ts";
import { createInboxRoutes, type InboxRouteDeps } from "./inbox.ts";
import { PASS, type RouteContext } from "./table.ts";

const AUTH = { kind: "loopback", scopes: ["admin", "client"] } as RequestAuth;
const view = (tab: string, unread = false) => ({ rows: [{ id: "line-1", text: "The launch moved to Friday.", tab, unread }] }) as unknown as InboxView;

function setup(over: Partial<InboxRouteDeps> = {}) {
  const marked: string[] = [];
  const route = createInboxRoutes({
    view: () => view("info", true), count: () => 1,
    markRead: (_auth, id) => { marked.push(`read ${id}`); return id === "line-1"; },
    markDone: (_auth, id) => { marked.push(`done ${id}`); return id === "line-1" ? "done" : id === "ask-1" ? "an ask" : "unknown"; },
    ...over,
  });
  const call = async (method: string, path: string) => {
    const sent: { status?: number; body?: any } = {};
    const out = await route({
      req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL(path, "http://127.0.0.1"), path, method, auth: AUTH,
      readBody: (async () => ({})) as RouteContext["readBody"],
      json: ((_res: ServerResponse, status: number, body: unknown) => { sent.status = status; sent.body = body; }) as RouteContext["json"],
    });
    return { out, ...sent };
  };
  return { call, marked };
}

it("answers with the viewer's inbox and its count, which a client session may read and mark", async () => {
  const { call, marked } = setup();
  expect(await call("GET", "/api/inbox/count")).toMatchObject({ status: 200, body: { count: 1 } });
  expect(await call("GET", "/api/inbox")).toMatchObject({ status: 200, body: { rows: [{ id: "line-1", tab: "info", unread: true }] } });
  expect(await call("POST", "/api/inbox/line-1/read")).toMatchObject({ status: 200, body: { rows: [{ id: "line-1" }] } });
  expect(await call("POST", "/api/inbox/line-1/done")).toMatchObject({ status: 200 });
  expect(marked).toEqual(["read line-1", "done line-1"]);
  expect(await call("DELETE", "/api/inbox")).toMatchObject({ status: 405 });
  expect(await call("GET", "/api/inbox/line-1/read")).toMatchObject({ status: 405 });
  expect((await call("GET", "/api/needs-you")).out).toBe(PASS);
  for (const [method, path] of [["GET", "/api/inbox"], ["GET", "/api/inbox/count"], ["POST", "/api/inbox/line-1/read"], ["POST", "/api/inbox/line-1/done"]] as const) {
    expect(requiredScope(method, path), `${method} ${path}`).toBe("client");
  }
});

it("says so for a line that is not in this inbox, and refuses to mark an open ask done, which only its answer settles", async () => {
  const { call } = setup();
  for (const action of ["read", "done"]) {
    expect(await call("POST", `/api/inbox/gone/${action}`), action).toMatchObject({ status: 404, body: { error: "That line is not in your inbox.", errorKey: "serverError.inbox.lineMissing" } });
  }
  expect(await call("POST", "/api/inbox/ask-1/done")).toMatchObject({ status: 409, body: { error: "This waits on your answer: answer it, or close it, where it asks.", errorKey: "serverError.inbox.answerRequired" } });
});

it("answers 404 where there is no inbox", async () => {
  const { call } = setup({ view: () => null, count: () => null });
  expect(await call("GET", "/api/inbox")).toMatchObject({ status: 404, body: { error: "There is no inbox here.", errorKey: "serverError.inbox.missing" } });
  expect(await call("GET", "/api/inbox/count")).toMatchObject({ status: 404 });
});
