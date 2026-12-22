// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { CHOICES, type Choice } from "../../core/access/access.ts";
import type { HostLine } from "../../core/access/view.ts";
import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { createClients } from "./clients.ts";

/** Every field an answer of the portal may carry, at any depth. A field not here is a leak or a new feature that has to be
 * looked at and added by hand. */
const ALLOWED = new Set([
  "error", "code", "ok", "session", "email", "name", "shares", "id", "title", "assistant", "can", "view", "comment", "chat",
  "lines", "at", "from", "text", "activity", "notice", "goal", "objective", "status", "done", "total", "items", "working", "mark", "earlier", "same", "comments",
]);
const fields = (value: unknown, into = new Set<string>()): Set<string> => {
  if (Array.isArray(value)) for (const one of value) fields(one, into);
  else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) { into.add(key); fields(inner, into); }
  return into;
};

const PRIVATE = ["OWNER-MAIN-THREAD", "OTHER-CLIENT-ROOM", "sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "/Users/owner", "claude-opus", "costUsd", "raj@other.test"];

async function world() {
  const clock = manualClock();
  const lines = new Map<string, HostLine[]>([["main", [{ id: "m1", at: 1, role: "user", kind: "text", text: "OWNER-MAIN-THREAD budget ceiling" }]]]);
  const rooms = new Set<string>();
  const sent: string[] = [];
  const clients = createClients({
    dataDir: "/data", fs: memoryFs(), clock,
    bot: (id) => (id === "b1" ? { id, name: "Sprout" } : null),
    conversation: (_botId, threadId) => (lines.has(threadId) ? { title: `Thread ${threadId}`, room: rooms.has(threadId) } : undefined),
    openRoom: () => { const id = `room-${rooms.size + 1}`; rooms.add(id); lines.set(id, [{ id: `${id}-1`, at: 1, role: "bot", kind: "text", text: `Welcome. Key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA` }, { id: `${id}-2`, at: 2, role: "bot", kind: "activity", toolName: "Read" }]); return id; },
    lines: (threadId) => lines.get(threadId) ?? [],
    busy: () => false,
    send: async (_botId, threadId, text) => void sent.push(`${threadId}:${text}`),
    engine: () => ({ confines: true, billing: "metered" }),
    anyEngine: () => false,
    linkBase: () => "https://desk.example.test",
    settings: () => ({ anyEngine: false, roomUnitsPerDay: 500_000 }),
    saveSettings: () => {},
    admit: () => ({ ok: true, release: () => {} }),
  });
  const owner = async (method: string, path: string, body?: unknown) => (await clients.owner(method, path, body ?? null))!.body as any;
  const join = async (email: string, choice: Choice) => {
    const made = await owner("POST", "/invitations", { botId: "b1", email, choice });
    const session = ((await clients.portal("POST", "/accept", "", { token: made.token }))!.body as { session: string }).session;
    return { share: made.share.id as string, room: made.share.conversationId as string, session, key: made.person.key as string };
  };
  return { clients, owner, join, lines, sent, clock };
}

const ROUTES: { method: string; path: (share: string) => string; body?: unknown; needs?: "view" | "comment" | "chat" }[] = [
  { method: "GET", path: () => "/me" },
  { method: "GET", path: () => "/shares" },
  { method: "GET", path: (share) => `/shares/${share}/messages`, needs: "view" },
  { method: "POST", path: (share) => `/shares/${share}/messages`, body: { text: "hello" }, needs: "chat" },
  { method: "GET", path: (share) => `/shares/${share}/comments`, needs: "comment" },
  { method: "POST", path: (share) => `/shares/${share}/comments`, body: { text: "a note" }, needs: "comment" },
  { method: "POST", path: () => "/sign-out" },
];

describe("every portal route, for every choice and every kind of session", () => {
  for (const choice of Object.keys(CHOICES) as Choice[]) {
    it(`${choice}: answers what the choice allows and 404 for the rest, with no field or word that is not the client's`, async () => {
      const w = await world();
      const other = await w.join("raj@other.test", "chat");
      w.lines.get(other.room)!.push({ id: "o1", at: 3, role: "user", kind: "text", text: "OTHER-CLIENT-ROOM secret", via: "client" });
      const ana = await w.join("ana@client.test", "view");
      // Chat is granted through the owner's own route, as the owner would.
      await w.owner("PATCH", `/shares/${ana.share}`, { choice });
      for (const route of ROUTES.filter((one) => one.path("") !== "/sign-out")) {
        const out = (await w.clients.portal(route.method, route.path(ana.share), ana.session, route.body ?? null))!;
        const allowed = !route.needs || CHOICES[choice][route.needs];
        expect(out.status === 404, `${route.method} ${route.path(":id")} as ${choice}`).toBe(!allowed);
        if (allowed) expect(out.status, `${route.method} ${route.path(":id")}`).toBeLessThan(300);
        expect([...fields(out.body)].filter((field) => !ALLOWED.has(field)), `${route.method} ${route.path(":id")}`).toEqual([]);
        for (const word of PRIVATE) expect(JSON.stringify(out.body), `${route.method} ${route.path(":id")} ${word}`).not.toContain(word);
        // Another client's share, by its real id, is the same as one that does not exist.
        if (route.needs) expect((await w.clients.portal(route.method, route.path(other.share), ana.session, route.body ?? null))!, `${route.method} on another's share`).toEqual({ status: 404, body: { error: "Not found.", code: "not-found" } });
      }
      expect(w.sent.filter((line) => line.startsWith(other.room))).toEqual([]);
    });
  }

  it("answers 401 on every route for no session, a guess, a signed-out one, an expired one and a removed person's, and the same words each time", async () => {
    const w = await world();
    const ana = await w.join("ana@client.test", "chat");
    const signedOut = await w.join("bea@client.test", "view");
    await w.clients.portal("POST", "/sign-out", signedOut.session, null);
    const removed = await w.join("cy@client.test", "view");
    await w.owner("DELETE", `/people/${removed.key}`);
    const expired = await w.join("dee@client.test", "view");
    const sessions: Record<string, string> = { none: "", guess: "x".repeat(43), "signed out": signedOut.session, removed: removed.session };
    const check = async (label: string, session: string) => {
      for (const route of ROUTES) {
        const out = (await w.clients.portal(route.method, route.path(ana.share), session, route.body ?? null))!;
        expect(out, `${label}: ${route.method} ${route.path(":id")}`).toEqual({ status: 401, body: { error: "Sign in with your invitation link.", code: "sign-in" } });
      }
    };
    for (const [label, session] of Object.entries(sessions)) await check(label, session);
    w.clock.advance(31 * 24 * 60 * 60_000);
    await check("expired", expired.session);
    expect(w.sent).toEqual([]);
  });

  it("has nothing for a path or a method the portal does not have, the owner's routes among them", async () => {
    const w = await world();
    const ana = await w.join("ana@client.test", "chat");
    for (const [method, path] of [["GET", "/"], ["GET", "/admin"], ["GET", `/shares/${ana.share}`], ["DELETE", `/shares/${ana.share}/messages`], ["PUT", `/shares/${ana.share}/comments`], ["GET", `/shares/${ana.share}/preview`], ["GET", "/people"], ["GET", "/audit"], ["GET", "/settings"], ["POST", "/invitations"], ["GET", `/shares/../../audit/messages`]] as const) {
      // Nothing, or the same "not found" as anything that is not theirs: either way the door answers 404.
      const out = await w.clients.portal(method, path, ana.session, null);
      expect(out === null || (out.status === 404 && (out.body as { code?: string }).code === "not-found"), `${method} ${path}`).toBe(true);
    }
  });
});
