// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import type { HostLine } from "../../core/access/view.ts";
import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { createClients, type ClientsDeps } from "./clients.ts";

function setup(patch: Partial<ClientsDeps> = {}, fs = memoryFs(), clock = manualClock()) {
  const lines = new Map<string, HostLine[]>([
    ["main", [{ id: "x1", at: 1, role: "user", kind: "text", text: "Owner's private planning" }]],
    ["report", [
      { id: "r1", at: 1, role: "bot", kind: "text", text: "March summary: revenue up 4%. Key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
      { id: "r2", at: 2, role: "bot", kind: "activity", toolName: "Read ledger.xlsx" },
    ]],
  ]);
  const rooms = new Set<string>();
  let written = 0;
  const sent: { botId: string; threadId: string; text: string }[] = [];
  const told: import("./clients.ts").ClientNews[] = [];
  const state = { busy: false, admit: true, sendFails: false, strands: false, confines: true, withholds: true, billing: "metered" as "metered" | "subscription" | undefined, anyEngine: false, roomUnits: 500_000, searches: undefined as boolean | undefined, writes: undefined as boolean | undefined };
  const clients = createClients({
    dataDir: "/data", fs, clock,
    bot: (id) => (id === "b1" ? { id, name: "Sprout" } : null),
    conversation: (botId, threadId) => (botId === "b1" && lines.has(threadId) ? { title: `Thread ${threadId}`, room: rooms.has(threadId) } : undefined),
    openRoom: (botId, title) => {
      if (botId !== "b1") return null;
      const id = `room-${rooms.size + 1}`;
      rooms.add(id);
      lines.set(id, [{ id: `${id}-hello`, at: 1, role: "bot", kind: "text", text: `Welcome to ${title}` }]);
      return id;
    },
    lines: (threadId) => lines.get(threadId) ?? [],
    busy: () => state.busy,
    send: async (botId, threadId, text, again) => {
      if (state.sendFails && !state.strands) throw new Error("engine down");
      if (!again) lines.get(threadId)!.push({ id: `c${++written}`, at: 5, role: "user", kind: "text", text, via: "client" });
      if (state.sendFails) throw new Error("engine down");
      sent.push({ botId, threadId, text });
    },
    engine: () => ({ confines: state.confines, withholds: state.withholds, ...(state.billing ? { billing: state.billing } : {}), ...(state.searches === undefined ? {} : { searches: state.searches }), ...(state.writes === undefined ? {} : { writes: state.writes }) }),
    anyEngine: () => state.anyEngine,
    settings: () => ({ anyEngine: state.anyEngine, roomUnitsPerDay: state.roomUnits }),
    saveSettings: (next) => { state.anyEngine = next.anyEngine; state.roomUnits = next.roomUnitsPerDay; },
    linkBase: () => "https://desk.example.test/",
    tell: (news) => void told.push(news),
    admit: () => (state.admit ? { ok: true, release: () => void released.push(1) } : { ok: false, detail: "This room's daily budget is reached." }),
    ...patch,
  });
  const released: number[] = [];
  const owner = async (method: string, path: string, body?: unknown) => (await clients.owner(method, path, body ?? null))!;
  const portal = async (method: string, path: string, token = "", body?: unknown) => (await clients.portal(method, path, token, body ?? null))!;
  async function invited(body: Record<string, unknown>) {
    const made = await owner("POST", "/invitations", { botId: "b1", ...body });
    if (made.status !== 201) throw new Error(JSON.stringify(made));
    const answer = made.body as { token: string; share: { id: string; conversationId: string }; person: { key: string } };
    const signed = await portal("POST", "/accept", "", { token: answer.token });
    return { ...answer, session: (signed.body as { session: string }).session };
  }
  return { clients, owner, portal, invited, state, sent, released, fs, clock, lines, told };
}

describe("on an install where an admin does not see every conversation", () => {
  it("a share of a conversation hidden from them is not there for them: not listed, previewed, changed or ended", async () => {
    const { clients, owner, invited } = setup();
    const made = await invited({ email: "ana@client.test", choice: "view-comment" });
    const hidden = made.share.conversationId;
    const other = await owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", choice: "view-comment", roomTitle: "A second room" });
    const seen = (other.body as { share: { id: string; conversationId: string } }).share;
    const sees = (botId: string, conversationId?: string) => botId === "b1" && conversationId !== hidden;
    const asAdmin = async (method: string, path: string, body?: unknown) => (await clients.owner(method, path, body ?? null, sees))!;

    const listed = (await asAdmin("GET", "")).body as { people: Array<{ shares: Array<{ id: string }> }> };
    expect(listed.people[0]!.shares.map((share) => share.id)).toEqual([seen.id]);
    for (const [method, path, body] of [
      ["GET", `/shares/${made.share.id}/preview`], ["GET", `/shares/${made.share.id}/comments`],
      ["PATCH", `/shares/${made.share.id}`, { choice: "view" }], ["PATCH", `/shares/${made.share.id}`, { showToolActivity: true }], ["DELETE", `/shares/${made.share.id}`],
    ] as const) {
      expect((await asAdmin(method, path, body)).status, `${method} ${path}`).toBe(404);
    }
    expect((await asAdmin("POST", "/invitations", { botId: "b1", conversationId: hidden, email: "eve@client.test", choice: "view" })).status).toBe(404);
    // Nothing was changed by the refusals: the owner still finds the share as it was.
    expect((await owner("GET", `/shares/${made.share.id}/preview`)).status).toBe(200);
    expect(((await owner("GET", "")).body as { people: Array<{ shares: unknown[] }> }).people[0]!.shares).toHaveLength(2);
    // What they do see, they work with as before.
    expect((await asAdmin("GET", `/shares/${seen.id}/preview`)).status).toBe(200);
    expect((await asAdmin("PATCH", `/shares/${seen.id}`, { choice: "view" })).status).toBe(200);
    expect((await asAdmin("DELETE", `/shares/${seen.id}`)).status).toBe(200);
  });

  it("a bot hidden from them cannot be invited to, and is not said to offer chat", async () => {
    const { clients } = setup();
    const blind = async (method: string, path: string, body?: unknown) => (await clients.owner(method, path, body ?? null, () => false))!;
    expect(await blind("POST", "/invitations", { botId: "b1", email: "ana@client.test", choice: "view" })).toMatchObject({ status: 404, body: { error: "There is no such bot." } });
    expect((await blind("GET", "/bots/b1/chat")).body).toEqual({ offered: false, reason: "no-bot" });
    expect(clients.state().shares).toEqual([]);
  });
});

describe("inviting a client", () => {
  it("opens a room for them when none is named, and gives the link's token once", async () => {
    const { owner, fs } = setup();
    const made = await owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", name: "Ana", choice: "view-comment" });
    expect(made.status).toBe(201);
    const body = made.body as any;
    expect(body.share).toMatchObject({ room: true, choice: "view-comment", title: "Thread room-1", botName: "Sprout" });
    expect(body.token).toMatch(/^[\w-]{40,}$/);
    expect(fs.files.get("/data/core/clients.json")).not.toContain(body.token);
    expect((await owner("GET", "")).body).toMatchObject({ people: [{ email: "ana@client.test", name: "Ana", sessions: 0, shares: [{ choice: "view-comment" }] }] });
    expect(JSON.stringify((await owner("GET", "")).body)).not.toContain(body.token);
  });

  it("shares an existing conversation to view or comment, and refuses chat there", async () => {
    const { owner } = setup();
    expect((await owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", conversationId: "report", choice: "view" })).status).toBe(201);
    expect(await owner("POST", "/invitations", { botId: "b1", email: "raj@client.test", conversationId: "report", choice: "chat" })).toMatchObject({ status: 409, body: { code: "chat-needs-room" } });
  });

  it("refuses an unknown bot, conversation, choice or address", async () => {
    const { owner } = setup();
    expect((await owner("POST", "/invitations", { botId: "nope", email: "a@b.test", choice: "view" })).status).toBe(404);
    expect((await owner("POST", "/invitations", { botId: "b1", email: "a@b.test", conversationId: "nope", choice: "view" })).status).toBe(404);
    expect((await owner("POST", "/invitations", { botId: "b1", email: "a@b.test", choice: "edit" })).status).toBe(400);
    expect((await owner("POST", "/invitations", { botId: "b1", email: "not-an-address", choice: "view" })).status).toBe(400);
  });

  it("offers chat only where a client's turns can be confined, counted, and paid per use", async () => {
    const w = setup();
    const ask = () => w.owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", choice: "chat" });
    const offered = async () => (await w.owner("GET", "/bots/b1/chat")).body;
    w.state.confines = false;
    expect(await ask()).toMatchObject({ status: 409, body: { reason: "cannot-confine", error: expect.stringContaining("confined turn") } });
    w.state.confines = true;
    w.state.billing = "subscription";
    expect(await ask()).toMatchObject({ status: 409, body: { reason: "not-metered", error: expect.stringContaining("pay-per-use") } });
    w.state.billing = undefined;
    expect((await ask()).status).toBe(409);
    expect(await offered()).toEqual({ offered: false, reason: "not-metered" });
    w.state.anyEngine = true;
    expect(await offered()).toEqual({ offered: true });
    expect((await w.owner("GET", "/bots/nope/chat")).body).toEqual({ offered: false, reason: "no-bot" });
    expect((await ask()).status).toBe(201);
  });
});

describe("what a client can reach", () => {
  it("is nothing without a session, and only their own shares with one", async () => {
    const { invited, portal } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "view" });
    const raj = await invited({ email: "raj@other.test", choice: "view" });
    for (const path of ["/me", "/shares", `/shares/${ana.share.id}/messages`]) expect((await portal("GET", path)).status).toBe(401);
    expect((await portal("GET", "/shares", "a-guess")).status).toBe(401);
    expect((await portal("GET", "/me", ana.session)).body).toEqual({ email: "ana@client.test" });
    expect((await portal("GET", "/shares", ana.session)).body).toEqual({ shares: [{ id: ana.share.id, title: "Thread room-1", assistant: "Sprout", can: { view: true, comment: false, chat: false } }] });
    expect(await portal("GET", `/shares/${raj.share.id}/messages`, ana.session)).toEqual({ status: 404, body: { error: "Not found.", code: "not-found" } });
    expect(await portal("GET", "/shares/does-not-exist/messages", ana.session)).toEqual({ status: 404, body: { error: "Not found.", code: "not-found" } });
    expect(JSON.stringify((await portal("GET", "/shares", ana.session)).body)).not.toContain("raj");
  });

  it("view: reads the conversation through the projection, with secrets redacted and no tool activity", async () => {
    const { invited, portal } = setup();
    const ana = await invited({ email: "ana@client.test", conversationId: "report", choice: "view" });
    const read = await portal("GET", `/shares/${ana.share.id}/messages`, ana.session);
    expect(read.status).toBe(200);
    const body = read.body as { lines: any[]; working: boolean };
    expect(body.lines).toHaveLength(1);
    expect(body.lines[0]).toMatchObject({ id: "r1", from: "assistant" });
    expect(body.lines[0].text).toContain("March summary: revenue up 4%.");
    expect(JSON.stringify(body)).not.toContain("sk-ant-api03-AAAA");
    expect(JSON.stringify(body)).not.toContain("ledger");
    expect((await portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text: "hello" })).status).toBe(404);
    expect((await portal("GET", `/shares/${ana.share.id}/comments`, ana.session)).status).toBe(404);
  });

  it("comment: leaves notes for the team and reads their own, but cannot read the conversation", async () => {
    const { invited, portal, owner, sent } = setup();
    const ana = await invited({ email: "ana@client.test", conversationId: "report", choice: "comment" });
    expect((await portal("GET", `/shares/${ana.share.id}/messages`, ana.session)).status).toBe(404);
    expect((await portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: " Use the March figures. " })).status).toBe(201);
    expect((await portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: " " })).status).toBe(400);
    expect((await portal("GET", `/shares/${ana.share.id}/comments`, ana.session)).body).toMatchObject({ comments: [{ text: "Use the March figures." }] });
    expect((await owner("GET", `/shares/${ana.share.id}/comments`)).body).toMatchObject({ comments: [{ text: "Use the March figures." }] });
    expect(sent).toEqual([]);
  });

  it("view and comment: both, and still no way to write to the bot", async () => {
    const { invited, portal, sent } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "view-comment" });
    expect((await portal("GET", `/shares/${ana.share.id}/messages`, ana.session)).status).toBe(200);
    expect((await portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: "Looks good" })).status).toBe(201);
    expect((await portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text: "Do it" })).status).toBe(404);
    expect(sent).toEqual([]);
  });

  it("chat: the message goes into their room, to that bot, and they read the reply there", async () => {
    const { invited, portal, sent } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "chat" });
    expect(await portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text: "  Can I get the March report? " })).toEqual({ status: 202, body: { ok: true } });
    expect(sent).toEqual([{ botId: "b1", threadId: ana.share.conversationId, text: "Can I get the March report?" }]);
    const read = (await portal("GET", `/shares/${ana.share.id}/messages`, ana.session)).body as { lines: any[] };
    expect(read.lines.at(-1)).toMatchObject({ from: "you", text: "Can I get the March report?" });
    expect((await portal("GET", `/shares/${ana.share.id}/comments`, ana.session)).status).toBe(404);
  });

  it("chat is held, in words for the client, while the bot answers, when the room's budget is used, or when the engine fails", async () => {
    const w = setup();
    const ana = await w.invited({ email: "ana@client.test", choice: "chat" });
    const say = () => w.portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text: "Hello" });
    w.state.busy = true;
    expect(await say()).toMatchObject({ status: 409, body: { code: "busy" } });
    w.state.busy = false;
    w.state.admit = false;
    expect(await say()).toEqual({ status: 429, body: { error: "The assistant is paused for today. Your message was not sent.", code: "paused" } });
    w.state.admit = true;
    w.state.sendFails = true;
    expect((await say()).status).toBe(409);
    expect(w.released).toHaveLength(1);
    w.state.sendFails = false;
    w.state.billing = "subscription";
    expect((await say()).status).toBe(409);
    expect((await w.portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text: "" })).status).toBe(400);
    expect(w.sent).toEqual([]);
  });

  it("does not write a message twice when its turn could not start and the client tries again", async () => {
    const w = setup();
    const ana = await w.invited({ email: "ana@client.test", choice: "chat" });
    const room = ana.share.conversationId;
    const say = (text: string) => w.portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text });
    const theirs = () => w.lines.get(room)!.filter((line) => line.role === "user").map((line) => line.text);
    w.state.sendFails = true;
    w.state.strands = true;
    expect(await say("Is the report ready?")).toMatchObject({ status: 409, body: { code: "try-again" } });
    expect(theirs()).toEqual(["Is the report ready?"]);
    expect(await say("Is the report ready?")).toMatchObject({ status: 409, body: { code: "try-again" } });
    expect(theirs()).toEqual(["Is the report ready?"]);
    // A line the app wrote about the failure does not make the message look answered.
    w.lines.get(room)!.push({ id: "n1", at: 5, role: "bot", kind: "activity", toolName: "The step could not start" });
    w.state.sendFails = false;
    expect((await say("Is the report ready?")).status).toBe(202);
    expect(theirs()).toEqual(["Is the report ready?"]);
    expect(w.sent).toEqual([{ botId: "b1", threadId: room, text: "Is the report ready?" }]);
    // Other words are another message, and so is the same question once the bot has answered the first.
    expect((await say("And the invoice?")).status).toBe(202);
    w.lines.get(room)!.push({ id: "a1", at: 6, role: "bot", kind: "text", text: "Both are ready." });
    expect((await say("And the invoice?")).status).toBe(202);
    expect(theirs()).toEqual(["Is the report ready?", "And the invoice?", "And the invoice?"]);
  });
});

describe("the owner's control", () => {
  it("changes what a client may do at once, and a revoked share is gone for them", async () => {
    const { invited, portal, owner } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "view" });
    expect((await owner("PATCH", `/shares/${ana.share.id}`, { choice: "comment" })).body).toMatchObject({ share: { choice: "comment" } });
    expect((await portal("GET", `/shares/${ana.share.id}/messages`, ana.session)).status).toBe(404);
    expect((await portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: "note" })).status).toBe(201);
    expect((await owner("PATCH", `/shares/${ana.share.id}`, { choice: "chat" })).status).toBe(200);
    expect((await owner("PATCH", `/shares/${ana.share.id}`, { choice: "everything" })).status).toBe(400);
    expect((await owner("PATCH", "/shares/nope", { choice: "view" })).status).toBe(404);
    expect((await owner("DELETE", `/shares/${ana.share.id}`)).status).toBe(200);
    expect((await portal("GET", "/shares", ana.session)).body).toEqual({ shares: [] });
    expect((await portal("GET", `/shares/${ana.share.id}/messages`, ana.session)).status).toBe(404);
  });

  it("can turn on tool activity, which the client then sees as the tool's name only", async () => {
    const { invited, portal, owner } = setup();
    const ana = await invited({ email: "ana@client.test", conversationId: "report", choice: "view" });
    await owner("PATCH", `/shares/${ana.share.id}`, { showToolActivity: true });
    const lines = ((await portal("GET", `/shares/${ana.share.id}/messages`, ana.session)).body as { lines: any[] }).lines;
    expect(lines).toContainEqual({ id: "r2", at: 2, from: "assistant", activity: "Read ledger.xlsx" });
  });

  it("previews exactly what the client is sent", async () => {
    const { invited, portal, owner } = setup();
    const ana = await invited({ email: "ana@client.test", conversationId: "report", choice: "view" });
    const preview = (await owner("GET", `/shares/${ana.share.id}/preview`)).body as { lines: unknown };
    const actual = (await portal("GET", `/shares/${ana.share.id}/messages`, ana.session)).body as { lines: unknown };
    expect(JSON.stringify(preview.lines)).toBe(JSON.stringify(actual.lines));
  });

  it("removing a person ends their session at once, and their old link too", async () => {
    const { invited, portal, owner } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "view" });
    expect((await owner("DELETE", `/people/${ana.person.key}`)).status).toBe(200);
    expect((await portal("GET", "/shares", ana.session)).status).toBe(401);
    expect((await portal("POST", "/accept", "", { token: ana.token })).status).toBe(401);
    expect((await owner("GET", "")).body).toEqual({ people: [] });
    expect((await owner("DELETE", `/people/${ana.person.key}`)).status).toBe(404);
  });

  it("a link works once, a client can sign out, and everything is in the owner's record without any secret", async () => {
    const { invited, portal, fs } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "view-comment" });
    expect((await portal("POST", "/accept", "", { token: ana.token })).status).toBe(401);
    await portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: "note" });
    expect((await portal("POST", "/sign-out", ana.session)).status).toBe(200);
    expect((await portal("GET", "/shares", ana.session)).status).toBe(401);
    const audit = fs.files.get("/data/core/clients-audit.ndjson")!;
    expect(audit.trim().split("\n").map((line) => JSON.parse(line).what)).toEqual(["invited", "signed-in", "commented"]);
    expect(audit).not.toContain(ana.token);
    expect(audit).not.toContain(ana.session);
  });

  it("keeps people, shares and sessions across a restart", async () => {
    const fs = memoryFs();
    const clock = manualClock();
    const before = setup({}, fs, clock);
    const ana = await before.invited({ email: "ana@client.test", conversationId: "report", choice: "view" });
    const after = setup({}, fs, clock);
    expect((await after.portal("GET", `/shares/${ana.share.id}/messages`, ana.session)).status).toBe(200);
  });

  it("gives the link as the portal's outside address with the token after the #, and a fresh one when the first is used", async () => {
    const { owner, portal } = setup();
    const made = (await owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", choice: "view" })).body as any;
    expect(made.link).toBe(`https://desk.example.test/hooks/portal#t=${made.token}`);
    expect((await owner("GET", "")).body).toMatchObject({ people: [{ linkWaiting: true, sessions: 0 }] });
    const first = (await portal("POST", "/accept", "", { token: made.token })).body as { session: string };
    expect((await owner("GET", "")).body).toMatchObject({ people: [{ linkWaiting: false, sessions: 1 }] });

    const again = await owner("POST", `/people/${made.person.key}/links`);
    expect(again.status).toBe(201);
    const fresh = again.body as { token: string; link: string };
    expect(fresh.link).toBe(`https://desk.example.test/hooks/portal#t=${fresh.token}`);
    const second = (await portal("POST", "/accept", "", { token: fresh.token })).body as { session: string };
    expect((await portal("GET", "/shares", first.session)).status).toBe(200);
    expect((await portal("GET", "/shares", second.session)).status).toBe(200);
    expect((await owner("POST", "/people/p_nobody/links")).status).toBe(404);
  });

  it("signs a person out everywhere without taking their shares away", async () => {
    const { invited, owner, portal } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "view" });
    expect(await owner("DELETE", `/people/${ana.person.key}/sessions`)).toEqual({ status: 200, body: { ended: 1 } });
    expect(await portal("GET", "/shares", ana.session)).toMatchObject({ status: 401, body: { code: "sign-in" } });
    expect((await owner("GET", "")).body).toMatchObject({ people: [{ sessions: 0, shares: [{ choice: "view" }] }] });
    expect((await owner("DELETE", "/people/p_nobody/sessions")).status).toBe(404);
  });

  it("shows the owner when a client last read a share and how many notes they left", async () => {
    const { invited, owner, portal, clock } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "view-comment" });
    expect(((await owner("GET", "")).body as any).people[0].shares[0]).toMatchObject({ notes: 0 });
    expect(((await owner("GET", "")).body as any).people[0].shares[0].seenAt).toBeUndefined();
    clock.advance(60_000);
    await portal("GET", `/shares/${ana.share.id}/messages`, ana.session);
    await portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: "One" });
    expect(((await owner("GET", "")).body as any).people[0].shares[0]).toMatchObject({ notes: 1, seenAt: clock.now() });
  });

  it("reads the record back for the owner, newest first, with the address instead of the key and no secret", async () => {
    const { invited, owner, portal } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "view-comment" });
    await portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: "note" });
    const events = ((await owner("GET", "/audit")).body as { events: any[] }).events;
    expect(events.map((event) => [event.what, event.person])).toEqual([["commented", "ana@client.test"], ["signed-in", "ana@client.test"], ["invited", "ana@client.test"]]);
    expect(JSON.stringify(events)).not.toContain(ana.token);
    expect(JSON.stringify(events)).not.toContain(ana.session);
  });

  it("gives every refusal a client can get a code their page can word", async () => {
    const w = setup();
    const ana = await w.invited({ email: "ana@client.test", choice: "chat" });
    const say = (text: string) => w.portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text });
    expect((await w.portal("POST", "/accept", "", { token: "nope" })).body).toMatchObject({ code: "link-invalid" });
    expect((await w.portal("GET", "/shares")).body).toMatchObject({ code: "sign-in" });
    expect((await say("")).body).toMatchObject({ code: "empty" });
    expect((await say("x".repeat(20_001))).body).toMatchObject({ code: "too-long" });
    w.state.busy = true;
    expect((await say("hi")).body).toMatchObject({ code: "busy" });
    w.state.busy = false;
    w.state.admit = false;
    expect((await say("hi")).body).toMatchObject({ code: "paused" });
    w.state.admit = true;
    w.state.sendFails = true;
    expect((await say("hi")).body).toMatchObject({ code: "try-again" });
    w.state.sendFails = false;
    w.state.confines = false;
    expect((await say("hi")).body).toMatchObject({ code: "unavailable" });
  });

  it("keeps the owner's two settings for clients, and writes each change in the record", async () => {
    const { owner, fs } = setup();
    expect((await owner("GET", "/settings")).body).toEqual({ anyEngine: false, roomUnitsPerDay: 500_000 });
    expect((await owner("PATCH", "/settings", { anyEngine: true })).body).toEqual({ anyEngine: true, roomUnitsPerDay: 500_000 });
    expect((await owner("PATCH", "/settings", { roomUnitsPerDay: 100_000 })).body).toEqual({ anyEngine: true, roomUnitsPerDay: 100_000 });
    expect((await owner("PATCH", "/settings", { roomUnitsPerDay: 1.5 })).status).toBe(400);
    expect(fs.files.get("/data/core/clients-audit.ndjson")!.trim().split("\n").map((line) => JSON.parse(line).detail)).toEqual(["any engine, 500000 a day per room", "any engine, 100000 a day per room"]);
  });

  it("checks the address before opening anything: a mistyped one leaves no room behind", async () => {
    const { owner, lines } = setup();
    const before = lines.size;
    expect(await owner("POST", "/invitations", { botId: "b1", email: "not-an-address", choice: "view" })).toMatchObject({ status: 400, body: { code: "bad-email" } });
    expect(lines.size).toBe(before);
  });

  it("keeps a room to the one client it was made for", async () => {
    const { owner, invited } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "chat" });
    const room = ana.share.conversationId;
    expect(await owner("POST", "/invitations", { botId: "b1", email: "raj@client.test", conversationId: room, choice: "view" })).toMatchObject({ status: 409, body: { code: "room-taken" } });
    expect((await owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", conversationId: room, choice: "view" })).status).toBe(201);
    // Ending her share does not free the room: what she wrote is still in it, and the next client would read it.
    expect((await owner("DELETE", `/shares/${ana.share.id}`)).status).toBe(200);
    expect(await owner("POST", "/invitations", { botId: "b1", email: "raj@client.test", conversationId: room, choice: "view" })).toMatchObject({ status: 409, body: { code: "room-taken" } });
    // A conversation that is not a room can be shown to several people: nobody writes there as a client.
    expect((await owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", conversationId: "report", choice: "view" })).status).toBe(201);
    expect((await owner("POST", "/invitations", { botId: "b1", email: "raj@client.test", conversationId: "report", choice: "view" })).status).toBe(201);
  });

  it("holds a client who leaves notes faster than a person would, in words their page has", async () => {
    const { invited, portal } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "comment" });
    const note = () => portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: "again" });
    for (let i = 0; i < 20; i++) expect((await note()).status).toBe(201);
    expect(await note()).toMatchObject({ status: 429, body: { code: "too-many" } });
  });

  it("knows which conversations are a client's room, for as long as one ever was", async () => {
    const { clients, invited, owner } = setup();
    const ana = await invited({ email: "ana@client.test", choice: "chat" });
    await invited({ email: "raj@client.test", conversationId: "report", choice: "view" });
    expect(clients.holdsRoom(ana.share.conversationId)).toBe(true);
    expect(clients.holdsRoom("report")).toBe(false);
    expect(clients.holdsRoom("main")).toBe(false);
    await owner("DELETE", `/shares/${ana.share.id}`);
    expect(clients.holdsRoom(ana.share.conversationId)).toBe(true);
  });

  it("sends the newest lines of a long conversation, says there are earlier ones, and nothing again that the page already holds", async () => {
    const { invited, portal, clients, lines, owner } = setup();
    const ana = await invited({ email: "ana@client.test", conversationId: "report", choice: "view" });
    for (let i = 0; i < 250; i++) lines.get("report")!.push({ id: `x${i}`, at: 10 + i, role: "bot", kind: "text", text: `line ${i}` });
    const first = (await portal("GET", `/shares/${ana.share.id}/messages`, ana.session)).body as { lines: { id: string }[]; mark: string; earlier?: boolean };
    expect(first.lines).toHaveLength(200);
    expect(first.lines[0]!.id).toBe("x50");
    expect(first.earlier).toBe(true);
    expect(first.mark).toMatch(/^[\w-]{22}$/);
    const again = (await clients.portal("GET", `/shares/${ana.share.id}/messages`, ana.session, null, { since: first.mark }))!.body;
    expect(again).toEqual({ same: true, working: false, can: { view: true, comment: false, chat: false }, mark: first.mark });
    lines.get("report")!.push({ id: "new", at: 999, role: "bot", kind: "text", text: "one more" });
    const changed = (await clients.portal("GET", `/shares/${ana.share.id}/messages`, ana.session, null, { since: first.mark }))!.body as { lines: { id: string }[]; mark: string };
    expect(changed.lines.at(-1)!.id).toBe("new");
    expect(changed.mark).not.toBe(first.mark);
    // What the owner previews is what is sent.
    expect(((await owner("GET", `/shares/${ana.share.id}/preview`)).body as { lines: unknown[] }).lines).toEqual(changed.lines);
    // A change of what the client may do is a change, even with the same lines.
    await owner("PATCH", `/shares/${ana.share.id}`, { choice: "view-comment" });
    expect((await clients.portal("GET", `/shares/${ana.share.id}/messages`, ana.session, null, { since: changed.mark }))!.body).toMatchObject({ can: { comment: true }, lines: expect.any(Array) });
  });

  it("says so when the link it makes would cross the network unencrypted, and not for this computer or https", async () => {
    const made = async (base: string) => (await setup({ linkBase: () => base }).owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", choice: "view" })).body as { insecure?: true; link: string };
    expect((await made("http://desk.example.test")).insecure).toBe(true);
    expect((await made("http://203.0.113.7:8800")).insecure).toBe(true);
    for (const base of ["https://desk.example.test", "http://127.0.0.1:8800", "http://localhost:8800", "http://[::1]:8800"]) expect((await made(base)).insecure, base).toBeUndefined();
    const w = setup({ linkBase: () => "http://desk.example.test" });
    const first = (await w.owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", choice: "view" })).body as { person: { key: string } };
    expect((await w.owner("POST", `/people/${first.person.key}/links`)).body).toMatchObject({ insecure: true });
  });

  it("tells the owner of every note, and of a client's messages once in a while rather than once each", async () => {
    const { invited, portal, owner, told, clock } = setup();
    const ana = await invited({ email: "ana@client.test", name: "Ana", choice: "chat" });
    const say = (text: string) => portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text });
    await say("First question");
    await say("Second, a minute later");
    expect(told).toEqual([{ kind: "message", botId: "b1", threadId: ana.share.conversationId, who: "Ana", title: "Thread room-1", text: "First question" }]);
    clock.advance(10 * 60_000);
    await say("Third, ten minutes on");
    expect(told.map((news) => news.text)).toEqual(["First question", "Third, ten minutes on"]);
    await owner("PATCH", `/shares/${ana.share.id}`, { choice: "comment" });
    await portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: "Note one, key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" });
    await portal("POST", `/shares/${ana.share.id}/comments`, ana.session, { text: "Note two" });
    expect(told.slice(2).map((news) => news.kind)).toEqual(["note", "note"]);
    expect(JSON.stringify(told)).not.toContain("AAAAAAAAAAAAAAAA");
  });

  it("a message that was not taken tells the owner nothing, and a failure to tell never fails what the client did", async () => {
    const w = setup({ tell: () => { throw new Error("notifications are down"); } });
    const ana = await w.invited({ email: "ana@client.test", choice: "chat" });
    expect((await w.portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text: "Hello" })).status).toBe(202);
    const quiet = setup();
    const bea = await quiet.invited({ email: "bea@client.test", choice: "chat" });
    quiet.state.busy = true;
    await quiet.portal("POST", `/shares/${bea.share.id}/messages`, bea.session, { text: "Hello" });
    expect(quiet.told).toEqual([]);
  });
});

describe("what a room's turns are kept from", () => {
  it("names what a room on this bot's engine never has, so the owner is not offered a switch that does nothing", async () => {
    const w = setup();
    await w.invited({ email: "ana@client.test", choice: "chat" });
    const share = async () => ((await w.owner("GET", "")).body as any).people[0].shares[0];
    expect(await share()).not.toHaveProperty("never");
    w.state.searches = true; w.state.writes = true;
    expect(await share()).not.toHaveProperty("never");
    w.state.writes = false;
    expect((await share()).never).toEqual(["files"]);
    w.state.searches = false;
    expect((await share()).never).toEqual(["web", "files"]);
  });

  it("is the owner's to switch per room, shown back to them, written to the audit, and nothing by default", async () => {
    const w = setup();
    const ana = await w.invited({ email: "ana@client.test", choice: "chat" });
    const room = ana.share.conversationId;
    expect(w.clients.roomOff(room)).toEqual([]);
    expect(((await w.owner("GET", "")).body as any).people[0].shares[0].off).toEqual([]);

    expect(await w.owner("PATCH", `/shares/${ana.share.id}`, { off: ["web"] })).toMatchObject({ status: 200, body: { share: { off: ["web"], choice: "chat" } } });
    expect(w.clients.roomOff(room)).toEqual(["web"]);
    expect(await w.owner("PATCH", `/shares/${ana.share.id}`, { off: ["files", "web"] })).toMatchObject({ status: 200, body: { share: { off: ["web", "files"] } } });
    expect(w.clients.roomOff(room)).toEqual(["web", "files"]);
    expect(await w.owner("PATCH", `/shares/${ana.share.id}`, { showToolActivity: true })).toMatchObject({ status: 200, body: { share: { off: ["web", "files"], showToolActivity: true } } });
    const audit = JSON.stringify((await w.owner("GET", "/audit")).body);
    expect(audit).toContain("without: web, files");

    expect(await w.owner("PATCH", `/shares/${ana.share.id}`, { off: [] })).toMatchObject({ status: 200, body: { share: { off: [] } } });
    expect(w.clients.roomOff(room)).toEqual([]);
    expect(w.clients.roomOff("main")).toEqual([]);
  });

  it("refuses what is not a room's tool, a share that is no room, and a list that is not one", async () => {
    const w = setup();
    const ana = await w.invited({ email: "ana@client.test", choice: "chat" });
    for (const off of [["shell"], "web", [1], { web: true }]) {
      expect((await w.owner("PATCH", `/shares/${ana.share.id}`, { off })).status, JSON.stringify(off)).toBe(400);
    }
    const plain = await w.invited({ email: "raj@client.test", conversationId: "report", choice: "view" });
    expect(await w.owner("PATCH", `/shares/${plain.share.id}`, { off: ["web"] })).toMatchObject({ status: 409, body: { code: "not-a-room" } });
    expect(((await w.owner("GET", "")).body as any).people.flatMap((person: any) => person.shares).find((share: any) => share.id === plain.share.id).off).toBeUndefined();
    expect(w.clients.roomOff(ana.share.conversationId)).toEqual([]);
  });

  it("cannot be switched for a bot whose engine cannot be kept from them, and can always be given back", async () => {
    const w = setup();
    const ana = await w.invited({ email: "ana@client.test", choice: "chat" });
    w.state.withholds = false;
    expect(await w.owner("PATCH", `/shares/${ana.share.id}`, { off: ["files"] })).toMatchObject({ status: 409, body: { code: "cannot-withhold" } });
    expect(await w.owner("PATCH", `/shares/${ana.share.id}`, { off: [] })).toMatchObject({ status: 200 });
    expect(w.clients.roomOff(ana.share.conversationId)).toEqual([]);
  });

  it("no turn is started in a room kept from a tool once the bot's engine can no longer be kept from it", async () => {
    const w = setup();
    const ana = await w.invited({ email: "ana@client.test", choice: "chat" });
    expect((await w.owner("PATCH", `/shares/${ana.share.id}`, { off: ["web"] })).status).toBe(200);
    expect((await w.portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text: "Hello" })).status).toBe(202);
    w.state.withholds = false;
    expect(await w.portal("POST", `/shares/${ana.share.id}/messages`, ana.session, { text: "Search the web for me" })).toMatchObject({ status: 409, body: { code: "unavailable" } });
    expect(w.sent.map((one) => one.text)).toEqual(["Hello"]);
  });

  it("stays kept when the share is taken back: a room never gets its tools back by losing its client", async () => {
    const w = setup();
    const ana = await w.invited({ email: "ana@client.test", choice: "chat" });
    await w.owner("PATCH", `/shares/${ana.share.id}`, { off: ["files"] });
    expect((await w.owner("DELETE", `/shares/${ana.share.id}`)).status).toBe(200);
    expect(w.clients.roomOff(ana.share.conversationId)).toEqual(["files"]);
  });
});
