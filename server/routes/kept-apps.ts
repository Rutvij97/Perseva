// GET  /api/connectors/users   which connected apps are kept for which bots and departments
// POST /api/connectors/users   { slug, only: { bots, teams } | null, was? }: keep one, or give it back to every bot.
//                              `was`: the list as the sender last read it; a list changed since is not written over (409)
// Owner and admins only: request-auth lets no client session reach a route that is not on its list.
import { z } from "zod";

import type { KeptApps } from "../kept-apps.ts";
import { PASS, type RouteHandler } from "./table.ts";

const users = z.object({ bots: z.array(z.string().regex(/^[\w-]{1,128}$/u)).max(500), teams: z.array(z.string().trim().min(1).max(60)).max(200) }).strict().nullable();
const body = z.object({ slug: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,119}$/u), only: users, was: users.optional() }).strict();
const listed = (list: z.infer<typeof users> | undefined) => (list ? JSON.stringify([[...new Set(list.bots)].sort(), [...new Set(list.teams.map((team) => team.trim()))].sort()]) : "");

export function createKeptAppsRoutes(deps: { keptApps: KeptApps }): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/connectors/users") return PASS;
    if (!auth.scopes.includes("admin")) return json(res, 403, { error: "Only the owner or an admin can say who uses a connected app." });
    res.setHeader("Cache-Control", "no-store");
    if (method === "GET") return json(res, 200, { apps: deps.keptApps.all() });
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return json(res, 415, { error: "content-type must be application/json" });
    const parsed = body.safeParse(await readBody(req, 65_536));
    if (!parsed.success) return json(res, 400, { error: "Name the app, and the bots and departments that may use it, or null for every bot." });
    if (parsed.data.was !== undefined && listed(parsed.data.was) !== listed(deps.keptApps.all()[parsed.data.slug])) return json(res, 409, { error: "Who can use this app was changed somewhere else meanwhile. Nothing was saved: open it again to see how it stands now." });
    deps.keptApps.set(parsed.data.slug, parsed.data.only);
    return json(res, 200, { apps: deps.keptApps.all() });
  };
}
