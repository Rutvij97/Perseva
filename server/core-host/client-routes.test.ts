// Copyright (c) 2026 the Perseva authors.
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { PASS } from "../routes/table.ts";
import { createClientOwnerRoutes, createPortal, PORTAL_COOKIE, PORTAL_SESSION_HEADER } from "./client-routes.ts";
import type { Answer } from "./clients.ts";

const OWNER = { kind: "loopback", scopes: [] } as unknown as RequestAuth;
const GUEST = { kind: "session", scopes: ["client"] } as unknown as RequestAuth;

type Seen = { method: string; path: string; token?: string; body: unknown };

function request(method: string, headers: Record<string, string> = {}, body?: string, remoteAddress = "203.0.113.9"): IncomingMessage {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(body)]) as unknown as IncomingMessage;
  Object.assign(req, { method, headers, socket: { remoteAddress } });
  return req;
}

function response() {
  const out: { status?: number; headers?: Record<string, string>; body?: any; text?: string } = {};
  const res = {
    writeHead: (status: number, headers: Record<string, string>) => { out.status = status; out.headers = headers; },
    end: (text: string) => { out.text = text; try { out.body = JSON.parse(text); } catch { out.body = undefined; } },
  } as unknown as ServerResponse;
  return { res, out };
}

async function route(handler: ReturnType<typeof createClientOwnerRoutes>, method: string, path: string, opts: { auth?: RequestAuth; body?: unknown; headers?: Record<string, string> } = {}) {
  let answered: { status: number; body: any } | undefined;
  const out = await handler({
    req: request(method, opts.headers), res: {} as ServerResponse, url: new URL(`http://localhost${path}`), path, method, auth: opts.auth ?? OWNER,
    json: ((_res: ServerResponse, status: number, payload: unknown) => { answered = { status, body: payload }; }) as never,
    readBody: (async () => opts.body ?? null) as never,
  });
  return out === PASS && !answered ? PASS : answered!;
}

describe("the owner's client routes", () => {
  function setup(answer: Answer | null = { status: 200, body: { people: [] } }) {
    const seen: Seen[] = [];
    const handler = createClientOwnerRoutes({
      clients: { owner: async (method, path, body) => (seen.push({ method, path, body }), answer) },
      owner: (auth) => auth === OWNER, refusal: "Only the owner can do that.",
    });
    return { handler, seen };
  }

  it("leaves every other path alone, including one that only starts with the same letters", async () => {
    const { handler, seen } = setup();
    expect(await route(handler, "GET", "/api/bots")).toBe(PASS);
    expect(await route(handler, "GET", "/api/clientsx")).toBe(PASS);
    expect(seen).toEqual([]);
  });

  it("hands the clients what this caller may see, and everything when the install has no such rule", async () => {
    const asked: Array<[string, string | undefined, boolean]> = [];
    const probe = (sees?: (auth: RequestAuth, botId: string, conversationId?: string) => boolean) => createClientOwnerRoutes({
      clients: { owner: async (_method, _path, _body, may) => { asked.push(["b1", "t1", may!("b1", "t1")], ["b2", undefined, may!("b2")]); return { status: 200, body: {} }; } },
      owner: () => true, ...(sees ? { sees } : {}), refusal: "Only the owner can do that.",
    });
    await route(probe((auth, botId, conversationId) => auth === OWNER && botId === "b1" && conversationId === "t1"), "GET", "/api/clients");
    expect(asked).toEqual([["b1", "t1", true], ["b2", undefined, false]]);
    asked.length = 0;
    await route(probe(), "GET", "/api/clients");
    expect(asked).toEqual([["b1", "t1", true], ["b2", undefined, true]]);
  });

  it("is for the owner only, and says so before reading anything", async () => {
    const { handler, seen } = setup();
    expect(await route(handler, "POST", "/api/clients/invitations", { auth: GUEST, body: { email: "a@b.test" } })).toEqual({ status: 403, body: { error: "Only the owner can do that." } });
    expect(await route(handler, "GET", "/api/clients", { auth: GUEST })).toMatchObject({ status: 403 });
    expect(seen).toEqual([]);
  });

  it("passes the rest of the path and the body, and never a body on a read or a delete", async () => {
    const { handler, seen } = setup();
    expect(await route(handler, "GET", "/api/clients")).toEqual({ status: 200, body: { people: [] } });
    await route(handler, "POST", "/api/clients/invitations", { body: { email: "a@b.test" } });
    await route(handler, "DELETE", "/api/clients/shares/s1", { body: { ignored: true } });
    expect(seen).toEqual([{ method: "GET", path: "", body: null }, { method: "POST", path: "/invitations", body: { email: "a@b.test" } }, { method: "DELETE", path: "/shares/s1", body: null }]);
  });

  it("answers not found for a path the clients do not have", async () => {
    const { handler } = setup(null);
    expect(await route(handler, "GET", "/api/clients/nothing")).toEqual({ status: 404, body: { error: "Not found." } });
  });
});

describe("the portal", () => {
  function setup(answerFor: (seen: Seen) => Answer | null = () => ({ status: 200, body: { ok: true } })) {
    const seen: Seen[] = [];
    let now = 0;
    const portal = createPortal({ clients: { portal: async (method, path, token, body) => { const call = { method, path, token, body }; seen.push(call); return answerFor(call); } }, now: () => now });
    const door = async (method: string, path: string, opts: { session?: string; body?: string; from?: string; language?: string } = {}) => {
      const { res, out } = response();
      const handled = await portal.door(request(method, { ...(opts.session ? { [PORTAL_SESSION_HEADER]: opts.session } : {}), ...(opts.language ? { "accept-language": opts.language } : {}) }, opts.body, opts.from), res, new URL(`http://host${path}`));
      return { handled, ...out };
    };
    return { portal, seen, door, tick: (ms: number) => { now += ms; } };
  }

  it("inside the app, reads the session from its own header and never from the app's", async () => {
    const { portal, seen } = setup();
    expect(await route(portal.routes, "GET", "/api/portal/shares", { headers: { [PORTAL_SESSION_HEADER]: "s-1", "x-omb-session": "the-owner's", authorization: "Bearer the-owner's" } })).toEqual({ status: 200, body: { ok: true } });
    expect(seen).toEqual([{ method: "GET", path: "/shares", token: "s-1", body: null }]);
    expect(await route(portal.routes, "GET", "/api/portals")).toBe(PASS);
    expect(await route(portal.routes, "GET", "/api/clients")).toBe(PASS);
  });

  it("from outside, answers only its own paths and leaves the rest to the other doors", async () => {
    const { door, seen } = setup();
    expect((await door("GET", "/hooks/bot-api/v1/messages")).handled).toBe(false);
    expect((await door("GET", "/hooks/portalx")).handled).toBe(false);
    expect((await door("GET", "/api/clients")).handled).toBe(false);
    expect(seen).toEqual([]);
    expect(await door("POST", "/hooks/portal/accept", { body: JSON.stringify({ token: "t" }) })).toMatchObject({ handled: true, status: 200, body: { ok: true }, headers: { "cache-control": "no-store" } });
    expect(await door("GET", "/hooks/portal/shares/s1/messages", { session: "s-1" })).toMatchObject({ handled: true, status: 200 });
    expect(seen).toEqual([{ method: "POST", path: "/accept", token: "", body: { token: "t" } }, { method: "GET", path: "/shares/s1/messages", token: "s-1", body: null }]);
  });

  it("from outside, serves the client's page at the portal's own address, with a fresh nonce each time and no one's data in it", async () => {
    const { door, seen } = setup();
    const first = await door("GET", "/hooks/portal", { session: "s-1" });
    const second = await door("GET", "/hooks/portal/");
    expect(first).toMatchObject({ handled: true, status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY" } });
    const nonce = (text: string) => /<script nonce="([^"]+)">/.exec(text)![1]!;
    expect(first.headers!["content-security-policy"]).toContain(`script-src 'nonce-${nonce(first.text!)}'`);
    expect(nonce(first.text!)).not.toBe(nonce(second.text!));
    expect(first.text).toContain("<title>Shared with you</title>");
    expect(seen).toEqual([]);
    expect((await door("POST", "/hooks/portal")).headers!["content-type"]).toBe("application/json; charset=utf-8");
  });

  it("from outside, refuses a body that is not JSON or is too large without calling anything", async () => {
    const { door, seen } = setup();
    expect(await door("POST", "/hooks/portal/accept", { body: "{not json" })).toMatchObject({ handled: true, status: 400, body: { error: "That request could not be read." } });
    expect(await door("POST", "/hooks/portal/accept", { body: JSON.stringify({ token: "x".repeat(70_000) }) })).toMatchObject({ handled: true, status: 413 });
    expect(seen).toEqual([]);
  });

  it("answers not found for an unknown path, and says nothing about why when something breaks", async () => {
    const quiet = setup(() => null);
    expect(await quiet.door("GET", "/hooks/portal/admin")).toMatchObject({ handled: true, status: 404, body: { error: "Not found." } });
    const broken = setup(() => { throw new Error("ENOENT /data/core/clients.json"); });
    expect(await broken.door("GET", "/hooks/portal/shares")).toMatchObject({ handled: true, status: 500, body: { error: "Something went wrong." } });
  });

  it("stops answering a caller after thirty refused sessions in a minute, and only that caller", async () => {
    const { door, seen, tick } = setup((call) => (call.token === "good" ? { status: 200, body: { ok: true } } : { status: 401, body: { error: "Sign in again." } }));
    for (let i = 0; i < 30; i++) expect((await door("GET", "/hooks/portal/shares", { session: `guess-${i}` })).status).toBe(401);
    expect(await door("GET", "/hooks/portal/shares", { session: "guess-31" })).toMatchObject({ status: 429, body: { error: "Too many tries. Wait a minute.", code: "too-many" } });
    expect((await door("GET", "/hooks/portal/shares", { session: "good" })).status).toBe(429);
    expect(seen).toHaveLength(30);
    expect((await door("GET", "/hooks/portal/shares", { session: "good", from: "198.51.100.7" })).status).toBe(200);
    tick(61_000);
    expect((await door("GET", "/hooks/portal/shares", { session: "good" })).status).toBe(200);
  });

  it("behind the proxy on this machine, counts each caller by the address the proxy gives, not the proxy's own", async () => {
    const seen: Seen[] = [];
    const portal = createPortal({ clients: { portal: async (method, path, token, body) => { seen.push({ method, path, token, body }); return token === "good" ? { status: 200, body: {} } : { status: 401, body: {} }; } } });
    const via = async (forwarded: string, session: string) => {
      const { res, out } = response();
      await portal.door(request("GET", { [PORTAL_SESSION_HEADER]: session, "x-forwarded-for": forwarded }, undefined, "127.0.0.1"), res, new URL("http://host/hooks/portal/shares"));
      return out.status;
    };
    for (let i = 0; i < 30; i++) expect(await via("203.0.113.50", `guess-${i}`)).toBe(401);
    expect(await via("203.0.113.50", "good")).toBe(429);
    expect(await via("198.51.100.20", "good")).toBe(200);
    // A caller that is not the local proxy cannot name an address of its own choosing.
    const { res, out } = response();
    await portal.door(request("GET", { [PORTAL_SESSION_HEADER]: "good", "x-forwarded-for": "203.0.113.50" }, undefined, "192.0.2.77"), res, new URL("http://host/hooks/portal/shares"));
    expect(out.status).toBe(200);
  });

  it("makes the installation's claim for anything that changes something, gives it back, and reads without one", async () => {
    const claims: string[] = [];
    const portal = createPortal({ clients: { portal: async () => { claims.push("handled"); return { status: 200, body: {} }; } }, claim: () => { claims.push("claimed"); return () => void claims.push("released"); } });
    const call = async (method: string, path: string, body?: string) => {
      const { res, out } = response();
      await portal.door(request(method, {}, body), res, new URL(`http://host${path}`));
      return out.status;
    };
    expect(await call("GET", "/hooks/portal/shares")).toBe(200);
    expect(claims).toEqual(["handled"]);
    expect(await call("POST", "/hooks/portal/shares/s1/messages", JSON.stringify({ text: "hi" }))).toBe(200);
    expect(claims).toEqual(["handled", "claimed", "handled", "released"]);
  });

  it("takes nothing while the installation is being moved or restored, and says to try again", async () => {
    let handled = 0;
    const portal = createPortal({ clients: { portal: async () => { handled += 1; return { status: 200, body: {} }; } }, claim: () => { throw new Error("moving"); } });
    const { res, out } = response();
    await portal.door(request("POST", {}, JSON.stringify({ text: "hi" })), res, new URL("http://host/hooks/portal/shares/s1/messages"));
    expect(out).toMatchObject({ status: 503, body: { code: "try-again" } });
    expect(handled).toBe(0);
    const read = response();
    await portal.door(request("GET"), read.res, new URL("http://host/hooks/portal/shares"));
    expect(read.out.status).toBe(200);
  });

  it("a client's ordinary refusals (not theirs, not allowed, busy) do not count against them", async () => {
    const { door } = setup(() => ({ status: 404, body: { error: "Not found." } }));
    for (let i = 0; i < 40; i++) expect((await door("GET", "/hooks/portal/shares/other/messages", { session: "good" })).status).toBe(404);
  });
});

describe("the portal's session as a cookie", () => {
  const TOKEN = "s".repeat(43);
  const SAME_SITE = { host: "desk.example.test", origin: "https://desk.example.test", "x-forwarded-proto": "https" };
  function setup() {
    const seen: { method: string; path: string; token: string; since?: string }[] = [];
    const portal = createPortal({ clients: { portal: async (method, path, token, _body, read) => {
      seen.push({ method, path, token, ...(read?.since ? { since: read.since } : {}) });
      if (path === "/accept") return (_body as { token?: string } | null)?.token === "used" ? { status: 401, body: { code: "link-invalid" } } : { status: 200, body: { session: TOKEN, email: "ana@client.test" } };
      return token === TOKEN ? { status: 200, body: { ok: true } } : { status: 401, body: { code: "sign-in" } };
    } } });
    const door = async (method: string, path: string, headers: Record<string, string> = {}, body?: string) => {
      const out: { status?: number; headers?: Record<string, string>; body?: any } = {};
      const res = { writeHead: (status: number, sent: Record<string, string>) => { out.status = status; out.headers = sent; }, end: (text: string) => { out.body = JSON.parse(text); } } as unknown as ServerResponse;
      await portal.door(request(method, headers, body), res, new URL(`http://host${path}`));
      return out;
    };
    return { door, seen };
  }
  const cookie = { cookie: `theme=dark; ${PORTAL_COOKIE}=${TOKEN}; other=1` };

  it("gives a page that asks for it the session as a cookie no script can read, and leaves it out of what the page reads", async () => {
    const { door } = setup();
    const out = await door("POST", "/hooks/portal/accept", { ...SAME_SITE, "x-portal-cookie": "1" }, JSON.stringify({ token: "t" }));
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ email: "ana@client.test" });
    expect(out.headers!["set-cookie"]).toBe(`${PORTAL_COOKIE}=${TOKEN}; Path=/hooks/portal; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure`);
    // Someone calling by hand, with no page, is given the session to name in the header instead.
    const byHand = await door("POST", "/hooks/portal/accept", {}, JSON.stringify({ token: "t" }));
    expect(byHand.body).toEqual({ session: TOKEN, email: "ana@client.test" });
    expect(byHand.headers!["set-cookie"]).toBeUndefined();
    // Over plain http on this computer the cookie is not marked Secure, or the browser would drop it.
    const local = await door("POST", "/hooks/portal/accept", { host: "127.0.0.1:9", origin: "http://127.0.0.1:9", "x-portal-cookie": "1" }, JSON.stringify({ token: "t" }));
    expect(local.headers!["set-cookie"]).not.toContain("Secure");
  });

  it("reads with the cookie, and passes on what the page already holds", async () => {
    const { door, seen } = setup();
    expect((await door("GET", "/hooks/portal/shares/s1/messages?since=abc", cookie)).status).toBe(200);
    expect(seen).toEqual([{ method: "GET", path: "/shares/s1/messages", token: TOKEN, since: "abc" }]);
  });

  it("changes something on a cookie only for the portal's own page, never for another site or a request that says nothing of where it came from", async () => {
    const { door, seen } = setup();
    const post = (headers: Record<string, string>) => door("POST", "/hooks/portal/shares/s1/messages", { ...cookie, ...headers }, JSON.stringify({ text: "hi" }));
    expect((await post({})).status).toBe(403);
    expect((await post({ host: "desk.example.test", origin: "https://evil.example", "x-forwarded-proto": "https" })).status).toBe(403);
    expect((await post({ host: "desk.example.test", "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(seen).toEqual([]);
    expect((await post(SAME_SITE)).status).toBe(200);
    expect((await post({ host: "desk.example.test", "sec-fetch-site": "same-origin" })).status).toBe(200);
    // A caller that names its session in the header is not a browser acting on its own, and needs no such proof.
    expect((await door("POST", "/hooks/portal/shares/s1/messages", { [PORTAL_SESSION_HEADER]: TOKEN }, JSON.stringify({ text: "hi" }))).status).toBe(200);
  });

  it("takes the cookie back on sign-out and when the session is no longer good, and keeps it alive while it is used", async () => {
    const { door } = setup();
    const gone = `${PORTAL_COOKIE}=; Path=/hooks/portal; HttpOnly; SameSite=Strict; Max-Age=0; Secure`;
    expect((await door("POST", "/hooks/portal/sign-out", { ...cookie, ...SAME_SITE })).headers!["set-cookie"]).toBe(gone);
    expect((await door("GET", "/hooks/portal/shares", { cookie: `${PORTAL_COOKIE}=${"x".repeat(43)}`, ...SAME_SITE })).headers!["set-cookie"]).toBe(gone);
    expect((await door("GET", "/hooks/portal/me", { ...cookie, ...SAME_SITE })).headers!["set-cookie"]).toContain(`${PORTAL_COOKIE}=${TOKEN}; `);
    expect((await door("GET", "/hooks/portal/shares", { ...cookie, ...SAME_SITE })).headers!["set-cookie"]).toBeUndefined();
  });

  it("leaves the session alone when a signed-in browser opens a link that is used up", async () => {
    const { door } = setup();
    const out = await door("POST", "/hooks/portal/accept", { ...cookie, ...SAME_SITE, "x-portal-cookie": "1" }, JSON.stringify({ token: "used" }));
    expect(out.status).toBe(401);
    expect(out.body.code).toBe("link-invalid");
    expect(out.headers!["set-cookie"]).toBeUndefined();
  });

  it("ignores a cookie that does not have the shape of a session, and prefers the header when both are sent", async () => {
    const { door, seen } = setup();
    await door("GET", "/hooks/portal/shares", { cookie: `${PORTAL_COOKIE}=a b"<script>` });
    await door("GET", "/hooks/portal/shares", { cookie: `${PORTAL_COOKIE}=${"x".repeat(43)}`, [PORTAL_SESSION_HEADER]: TOKEN });
    expect(seen.map((call) => call.token)).toEqual(["", TOKEN]);
  });
});
