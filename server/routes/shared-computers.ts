// /api/shared-computers: a desktop lending its computer to this server (on a Cloud home, to My Cloud). A main-process-only
// secret binds poll, results and the device link to that desktop; with the feature off the family 404s like a build
// without it.
import type { IncomingMessage } from "node:http";
import { keptUnder } from "../../shared/earlier-names.ts";
import type { DeviceLinks } from "../device-links.ts";
import { requestSource, type RequestAuth } from "../request-auth.ts";
import type { SessionRecord } from "../sessions.ts";
import { responseGone, sharedComputerRegistration, type SharedComputers } from "../shared-computers.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";
import type { Upgrades } from "./upgrades.ts";

const LINK = /^\/api\/shared-computers\/([\w-]+)\/link$/;

/** A lending desktop's requests are held open on purpose, so they are not counted as work in progress. */
export const isLongPollPath = (path: string): boolean => path.startsWith("/api/shared-computers/");

/** The secret a desktop proves a link with, under the header's name now or the one an earlier desktop sends. */
const computerSecret = (req: IncomingMessage): string => String(keptUnder("x-psv-computer-secret", (name) => req.headers[name]) ?? "");

export function createSharedComputerRoutes(deps: {
  /** For this request: the maintainer flag, a Cloud home or a moved home; or, on a server only its one owner signs in to, that owner. */
  enabled: (auth: RequestAuth) => boolean;
  computers: SharedComputers;
  sessionLive: (id: string) => boolean;
  environmentId: string;
  principal: (auth: RequestAuth) => string | null;
  personKey: (session: Pick<SessionRecord, "id" | "email">) => string;
  /** Device links (a lent computer's internet connection); null where none are taken, and the path 404s. */
  links: DeviceLinks | null;
  upgrades: Upgrades;
}): RouteHandler {
  deps.upgrades.route((path) => LINK.test(path));
  return async ({ req, res, path, method, auth, json, readBody }: RouteContext): Promise<typeof PASS | void> => {
    if (path !== "/api/shared-computers" && !isLongPollPath(path)) return PASS;
    if (method === "GET" && path === "/api/shared-computers" && deps.enabled(auth)) {
      return json(res, 200, { computers: deps.computers.status(deps.principal(auth)), known: deps.computers.known(deps.principal(auth)) });
    }
    const link = LINK.exec(path);
    if (link && method === "GET" && deps.enabled(auth) && deps.links) {
      const pending = deps.upgrades.pending(req);
      if (!pending) return json(res, 426, { error: "WebSocket upgrade required" });
      if (auth.kind !== "session") return json(res, 403, { error: "Pair this desktop first" });
      if (!deps.sessionLive(auth.session.id)) return json(res, 401, { error: "Session ended" });
      const computer = deps.computers.linkable(link[1]!, auth.session.id, computerSecret(req));
      if (pending.socket.destroyed) return;
      pending.release();
      deps.links.accept({ req, socket: pending.socket, head: pending.head }, { ...computer, seenAs: requestSource(req) }, null);
      res.detachSocket(pending.socket);
      return;
    }
    if (method !== "POST" || path === "/api/shared-computers" || !deps.enabled(auth)) return PASS;
    if (auth.kind !== "session") return json(res, 403, { error: "Pair this desktop first" });
    if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) return json(res, 415, { error: "JSON required" });
    const body = await readBody(req, 4_000_000);
    if (!deps.enabled(auth)) return json(res, 404, { error: `no route: ${method} ${path}` });
    if (!deps.sessionLive(auth.session.id)) return json(res, 401, { error: "Session ended" });
    const secret = computerSecret(req);
    if (path === "/api/shared-computers/connect") {
      const parsed = sharedComputerRegistration.safeParse(body);
      if (!parsed.success) return json(res, 400, { error: "Invalid computer registration" });
      const registration = parsed.data;
      if (registration.environmentId !== deps.environmentId) return json(res, 409, { error: "Workspace identity changed. Pair again before sharing this computer." });
      deps.computers.register(registration, { session: auth.session.id, person: deps.personKey(auth.session) }, secret);
      return json(res, 200, { ok: true });
    }
    const route = /^\/api\/shared-computers\/([\w-]+)\/(poll|lease|result|disconnect)$/.exec(path);
    if (!route) return json(res, 404, { error: "not found" });
    const [, id, action] = route;
    if (action === "poll") {
      const job = await deps.computers.poll(id, auth.session.id, secret, responseGone(res));
      return json(res, 200, { job });
    }
    if (action === "lease") return json(res, 200, { active: deps.computers.liveJob(id, auth.session.id, secret, String(body?.jobId)) });
    if (action === "result") deps.computers.complete(id, auth.session.id, secret, String(body?.jobId), body?.result);
    if (action === "disconnect") deps.computers.disconnect(id, auth.session.id, secret, body?.paused === true);
    return json(res, 200, { ok: true });
  };
}
