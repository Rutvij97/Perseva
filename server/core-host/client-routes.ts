// Copyright (c) 2026 the Perseva authors.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { provesSameOrigin, requestSource, type RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { Answer, Clients } from "./clients.ts";
import { portalLanguage, portalPage, portalPageHeaders } from "./portal-page.ts";

/** The header a client's browser sends its session in. It is not the app's own session header, so the app's sign-in never
 * mistakes a client for one of its people, and a client's session opens nothing but the portal. */
export const PORTAL_SESSION_HEADER = "x-portal-session";
const OWNER = "/api/clients";
const PORTAL = "/api/portal";
/** The same portal on the receiver that is reachable from outside, beside webhooks and the Bot API. */
const PUBLIC_PORTAL = "/hooks/portal";
const BODY_MAX_BYTES = 64 * 1024;
const TRIES_PER_MINUTE = 30;

const header = (req: IncomingMessage, name: string): string => {
  const value = req.headers[name];
  return (Array.isArray(value) ? value[0] : value) ?? "";
};

/** A caller that keeps presenting sessions or links that are not good is slowed: thirty refusals a minute, then none. */
function limiter(now: () => number = Date.now) {
  const refused = new Map<string, number[]>();
  return {
    blocked(key: string): boolean {
      const recent = (refused.get(key) ?? []).filter((at) => now() - at < 60_000);
      if (recent.length) refused.set(key, recent); else refused.delete(key);
      return recent.length >= TRIES_PER_MINUTE;
    },
    note(key: string): void {
      refused.set(key, [...(refused.get(key) ?? []), now()]);
      if (refused.size > 5_000) refused.delete(refused.keys().next().value!);
    },
  };
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += (chunk as Buffer).length;
    if (bytes > BODY_MAX_BYTES) throw Object.assign(new Error("too large"), { status: 413 });
    chunks.push(chunk as Buffer);
  }
  if (!bytes) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("not JSON"), { status: 400 });
  }
}

/** The owner's routes. Only the owner or an admin reaches them; anyone else is told so. */
export function createClientOwnerRoutes(deps: {
  clients: Pick<Clients, "owner">;
  owner(auth: RequestAuth): boolean;
  /** What this caller may see of the install; left out, everything, as on an install with one owner. */
  sees?(auth: RequestAuth, botId: string, conversationId?: string): boolean;
  refusal: string;
}): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== OWNER && !path.startsWith(`${OWNER}/`)) return PASS;
    if (!deps.owner(auth)) return json(res, 403, { error: deps.refusal });
    const body = method === "GET" || method === "DELETE" ? null : await readBody(req);
    const out = await deps.clients.owner(method, path.slice(OWNER.length), body, (botId, conversationId) => deps.sees?.(auth, botId, conversationId) ?? true);
    return out ? json(res, out.status, out.body) : json(res, 404, { error: "Not found." });
  };
}

/** The cookie the client's page holds its session in. Scripts cannot read it, and the browser sends it only to the
 * portal's own paths: the portal shares a web address with the rest of the app when both sit behind one proxy. */
export const PORTAL_COOKIE = "perseva_portal";
const COOKIE_SECONDS = 30 * 24 * 60 * 60;
const BARE_TOKEN = /^[\w-]{20,200}$/;

function cookieOf(req: IncomingMessage): string {
  for (const part of header(req, "cookie").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === PORTAL_COOKIE) return part.slice(at + 1).trim();
  }
  return "";
}

function cookieFor(req: IncomingMessage, token: string | null): string {
  const secure = header(req, "x-forwarded-proto").split(",")[0]?.trim().toLowerCase() === "https" ? "; Secure" : "";
  return `${PORTAL_COOKIE}=${token ?? ""}; Path=${PUBLIC_PORTAL}; HttpOnly; SameSite=Strict; Max-Age=${token ? COOKIE_SECONDS : 0}${secure}`;
}

/** `claim`: the claim a webhook delivery makes on arrival, so nothing a client does lands in the middle of a move, a
 * backup or a restore. It throws when the installation cannot take work now, and returns how to give the claim back. */
export function createPortal(deps: { clients: Pick<Clients, "portal">; now?: () => number; claim?: () => () => void }) {
  const limit = limiter(deps.now);
  const HELD: Answer = { status: 503, body: { error: "The assistant cannot take this right now. Try again in a moment.", code: "try-again" } };

  /** A request that changes something is made under the claim; a read is not. */
  async function claimed(method: string, run: () => Promise<Answer>): Promise<Answer> {
    if (method === "GET" || !deps.claim) return run();
    let release: () => void;
    try {
      release = deps.claim();
    } catch {
      return HELD;
    }
    try {
      return await run();
    } finally {
      release();
    }
  }

  async function handle(method: string, path: string, session: string, body: unknown, caller: string, since?: string): Promise<Answer> {
    if (limit.blocked(caller)) return { status: 429, body: { error: "Too many tries. Wait a minute.", code: "too-many" } };
    const out = (await deps.clients.portal(method, path, session, body, since ? { since } : {})) ?? { status: 404, body: { error: "Not found.", code: "not-found" } };
    if (out.status === 401) limit.note(caller);
    return out;
  }

  /** On the app's own port, for the owner's computer and for tests. The session comes in its header, never a cookie. */
  const routes: RouteHandler = async ({ req, res, url, path, method, json, readBody }) => {
    if (path !== PORTAL && !path.startsWith(`${PORTAL}/`)) return PASS;
    const body = method === "GET" ? null : await readBody(req);
    const out = await claimed(method, () => handle(method, path.slice(PORTAL.length), header(req, PORTAL_SESSION_HEADER), body, requestSource(req), url.searchParams.get("since") ?? undefined));
    return json(res, out.status, out.body);
  };

  /** On the receiver reachable from outside. True when the request was the portal's. */
  const door = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    if (url.pathname !== PUBLIC_PORTAL && !url.pathname.startsWith(`${PUBLIC_PORTAL}/`)) return false;
    const send = (status: number, body: unknown, more: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...more });
      res.end(JSON.stringify(body));
    };
    const method = req.method ?? "GET";
    const rest = url.pathname.slice(PUBLIC_PORTAL.length);
    // The client's page itself. It holds no one's data: everything in it comes afterwards, through the calls below.
    if (method === "GET" && (rest === "" || rest === "/")) {
      const nonce = randomBytes(18).toString("base64");
      res.writeHead(200, portalPageHeaders(nonce));
      res.end(portalPage(portalLanguage(header(req, "accept-language")), nonce));
      return true;
    }
    const named = header(req, PORTAL_SESSION_HEADER);
    const kept = named ? "" : cookieOf(req);
    const byCookie = kept !== "";
    // A browser sends a cookie on its own, whoever asked. So a request that rides on one and changes something must
    // show it came from the portal's own page; a request that names its session in the header needs no such proof.
    if (byCookie && method !== "GET" && !provesSameOrigin(req)) {
      send(403, { error: "That request did not come from this page.", code: "not-found" });
      return true;
    }
    const wantsCookie = header(req, "x-portal-cookie") === "1";
    try {
      const body = method === "GET" ? null : await readJson(req);
      // The caller is who the trusted proxy on this machine says it is: behind one, every client shares its address.
      const out = await claimed(method, () => handle(method, rest, named || (BARE_TOKEN.test(kept) ? kept : ""), body, requestSource(req), url.searchParams.get("since") ?? undefined));
      const session = (out.body as { session?: unknown } | null)?.session;
      if (rest === "/accept" && out.status === 200 && wantsCookie && typeof session === "string") {
        // The page never holds the session: it goes to the browser's cookie store and is left out of what the page reads.
        const { session: _kept, ...shown } = out.body as Record<string, unknown>;
        send(200, shown, { "set-cookie": cookieFor(req, session) });
      } else if (byCookie && rest === "/sign-out" && out.status === 200) {
        send(200, out.body, { "set-cookie": cookieFor(req, null) });
      } else if (byCookie && out.status === 401 && rest !== "/accept") {
        // A refused link says nothing about the session this browser already has: opening a used link again must not end it.
        send(401, out.body, { "set-cookie": cookieFor(req, null) });
      } else if (byCookie && rest === "/me" && out.status === 200) {
        // The session's life slides while it is used; so does the cookie's.
        send(200, out.body, { "set-cookie": cookieFor(req, kept) });
      } else {
        send(out.status, out.body);
      }
    } catch (error) {
      const status = (error as { status?: unknown }).status;
      send(typeof status === "number" ? status : 500, { error: typeof status === "number" ? "That request could not be read." : "Something went wrong.", code: typeof status === "number" ? "unreadable" : "error" });
    }
    return true;
  };

  return { routes, door };
}
