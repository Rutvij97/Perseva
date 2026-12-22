// Copyright (c) 2026 the Perseva authors.
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";

import type { HostLine } from "../../core/access/view.ts";
import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import en from "../../src/locales/en.json" with { type: "json" };
import { createPortal } from "./client-routes.ts";
import { createClients } from "./clients.ts";
import { portalPage } from "./portal-page.ts";

const word = (key: string, params: Record<string, string | number> = {}) =>
  (en as Record<string, string>)[`server.portal.${key}`]!.replace(/\{(\w+)\}/g, (_m, name: string) => String(params[name]));
const BASE = "https://desk.example.test";
const open: Window[] = [];
afterEach(async () => { for (const window of open.splice(0)) { await window.happyDOM.abort(); window.close(); } });

/** The real client logic and the real portal door, with a bot that answers by a rule the test sets. */
function server() {
  const lines = new Map<string, HostLine[]>([["report", [{ id: "r1", at: 1, role: "bot", kind: "text", text: "March summary: revenue up 4%." }]]]);
  const rooms = new Set<string>();
  const state = { busy: false, admit: true, reply: "Here it is." as string | null };
  const calls: string[] = [];
  const replies: string[] = [];
  let n = 0;
  const clients = createClients({
    dataDir: "/data", fs: memoryFs(), clock: manualClock(),
    bot: (id) => (id === "b1" ? { id, name: "Sprout" } : null),
    conversation: (_botId, threadId) => (lines.has(threadId) ? { title: threadId === "report" ? "March report" : `Room ${threadId}`, room: rooms.has(threadId) } : undefined),
    openRoom: () => { const id = `room-${rooms.size + 1}`; rooms.add(id); lines.set(id, []); return id; },
    lines: (threadId) => lines.get(threadId) ?? [],
    busy: () => state.busy,
    send: async (_botId, threadId, text) => {
      const thread = lines.get(threadId)!;
      thread.push({ id: `m${++n}`, at: n, role: "user", kind: "text", text, via: "client" });
      if (state.reply === null) thread.push({ id: `m${++n}`, at: n, role: "bot", kind: "activity", toolName: "error: the engine fell over at /Users/owner", failed: true });
      else thread.push({ id: `m${++n}`, at: n, role: "bot", kind: "text", text: state.reply });
    },
    engine: () => ({ confines: true, billing: "metered" }),
    anyEngine: () => false,
    settings: () => ({ anyEngine: false, roomUnitsPerDay: 500_000 }),
    saveSettings: () => {},
    linkBase: () => BASE,
    admit: () => (state.admit ? { ok: true, release: () => {} } : { ok: false, detail: "cap" }),
  });
  const portal = createPortal({ clients });
  const owner = async (method: string, path: string, body?: unknown) => (await clients.owner(method, path, body ?? null))!.body as any;
  /** What a browser's fetch reaches: the outside door, and nothing else. The jar is that browser's cookie store, which
   * the page's script cannot read; the browser adds the cookie and says where the request came from, as a real one does. */
  const fetchFor = (jar: Jar) => async (input: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
    const url = new URL(input, BASE);
    calls.push(`${init.method ?? "GET"} ${url.pathname}${url.search ? "?since" : ""}`);
    const req = Readable.from(init.body === undefined ? [] : [Buffer.from(init.body)]) as unknown as IncomingMessage;
    const headers: Record<string, string> = { ...Object.fromEntries(Object.entries(init.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value])), host: new URL(BASE).host, origin: BASE, "x-forwarded-proto": "https", "sec-fetch-site": "same-origin" };
    if (jar.value) headers.cookie = `other=1; perseva_portal=${jar.value}`;
    Object.assign(req, { method: init.method ?? "GET", headers, socket: { remoteAddress: "203.0.113.9" } });
    const out: { status: number; text: string } = { status: 0, text: "" };
    const res = {
      writeHead: (status: number, sent: Record<string, string> = {}) => {
        out.status = status;
        const cookie = sent["set-cookie"];
        if (cookie) { jar.value = /^perseva_portal=([^;]*)/.exec(cookie)![1]!; jar.attributes = cookie.split("; ").slice(1); }
      },
      end: (text: string) => { out.text = text; },
    } as unknown as ServerResponse;
    if (!(await portal.door(req, res, url))) { out.status = 404; out.text = "{}"; }
    replies.push(out.text);
    return { status: out.status, json: async () => JSON.parse(out.text) };
  };
  return { clients, owner, fetchFor, lines, state, calls, replies };
}

interface Jar { value: string; attributes: string[] }

/** A browser tab on the portal. The page is the real one; the network is the door above. */
async function tab(s: ReturnType<typeof server>, address: string, jar: Jar = { value: "", attributes: [] }) {
  const window = new Window({ url: address, settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true } });
  open.push(window);
  (window as unknown as { fetch: unknown }).fetch = s.fetchFor(jar);
  window.document.write(portalPage("en", "n"));
  const text = () => window.document.getElementById("app")!.textContent ?? "";
  const until = (needle: string) => expect.poll(text, { timeout: 5_000, interval: 20 }).toContain(needle);
  const button = (label: string) => [...window.document.querySelectorAll("button")].find((one) => one.textContent?.includes(label));
  const areas = () => [...window.document.querySelectorAll("textarea")];
  /** Coming back to the tab reads at once, which is how a test sees a change without waiting out the timer. */
  const lookAgain = () => window.document.dispatchEvent(new window.Event("visibilitychange"));
  return { window, text, until, button, areas, lookAgain, jar };
}

async function invited(s: ReturnType<typeof server>, body: Record<string, unknown>) {
  const made = await s.owner("POST", "/invitations", { botId: "b1", email: "ana@client.test", ...body });
  return made as { link: string; token: string; share: { id: string; conversationId: string }; person: { key: string } };
}

describe("the client's page in a browser", () => {
  it("opens the invitation link, takes the token out of the address, and shows the conversation with a way to write", async () => {
    const s = server();
    const ana = await invited(s, { choice: "chat", roomTitle: "March" });
    const t = await tab(s, ana.link);
    await t.until(word("empty"));
    expect(t.window.location.href).toBe(`${BASE}/hooks/portal`);
    // The session is in the browser's cookie store, for the portal's paths only and out of any script's reach.
    expect(t.jar.value).toMatch(/^[\w-]{40,}$/);
    expect(t.jar.attributes).toEqual(["Path=/hooks/portal", "HttpOnly", "SameSite=Strict", "Max-Age=2592000", "Secure"]);
    expect(t.window.localStorage.length).toBe(0);
    expect(s.replies.join("")).not.toContain(t.jar.value);
    expect(t.text()).toContain("Room room-1");
    expect(t.text()).toContain(word("withAssistant", { assistant: "Sprout" }));
    expect(t.text()).toContain(word("signedInAs", { email: "ana@client.test" }));
    expect(t.areas().map((area) => area.placeholder)).toEqual([word("write", { assistant: "Sprout" })]);
    expect(s.calls.every((call) => call.split(" ")[1]!.startsWith("/hooks/portal/"))).toBe(true);
  });

  it("sends what the client writes and shows the answer, as text and never as markup", async () => {
    const s = server();
    s.state.reply = 'Done. <img src=x onerror="window.pwned = 1"> <b>bold</b>';
    const t = await tab(s, (await invited(s, { choice: "chat" })).link);
    await t.until(word("empty"));
    t.areas()[0]!.value = "Can I get the March report?";
    t.button(word("send"))!.click();
    await t.until("Done. <img src=x");
    expect(t.text()).toContain("Can I get the March report?");
    expect(t.text()).toContain(word("you"));
    expect(t.window.document.querySelectorAll("img, b").length).toBe(0);
    expect((t.window as unknown as { pwned?: number }).pwned).toBeUndefined();
    expect(t.areas()[0]!.value).toBe("");
    expect(t.text()).not.toContain(word("empty"));
  });

  it("draws the formatting of an answer, and shows the client's own words exactly as they typed them", async () => {
    const s = server();
    s.state.reply = "**Ready.** Two things:\n- the *March* report\n- `ledger.xlsx`\n\nMore at https://example.com/report.";
    const t = await tab(s, (await invited(s, { choice: "chat" })).link);
    await t.until(word("empty"));
    t.areas()[0]!.value = "Is the **March** report ready?";
    t.button(word("send"))!.click();
    await t.until("Ready.");
    const [mine, theirs] = [...t.window.document.querySelectorAll(".line .text")];
    expect(mine!.textContent).toBe("Is the **March** report ready?");
    expect(mine!.children.length).toBe(0);
    expect(theirs!.innerHTML).toBe('<p><strong>Ready.</strong> Two things:</p><ul><li>the <em>March</em> report</li><li><code>ledger.xlsx</code></li></ul><p>More at <a href="https://example.com/report" rel="noopener noreferrer" target="_blank">https://example.com/report</a>.</p>');
  });

  it("keeps what was written and says why when a message is not taken", async () => {
    const s = server();
    const t = await tab(s, (await invited(s, { choice: "chat" })).link);
    await t.until(word("empty"));
    t.areas()[0]!.value = "Hello";
    s.state.busy = true;
    t.button(word("send"))!.click();
    await t.until(word("busy"));
    expect(t.areas()[0]!.value).toBe("Hello");
    s.state.busy = false;
    s.state.admit = false;
    t.button(word("send"))!.click();
    await t.until(word("paused"));
    expect(t.areas()[0]!.value).toBe("Hello");
    expect(s.lines.get("room-1")).toEqual([]);
  });

  it("tells the client there was no answer, without the reason, when the bot's turn fails", async () => {
    const s = server();
    s.state.reply = null;
    const t = await tab(s, (await invited(s, { choice: "chat" })).link);
    await t.until(word("empty"));
    t.areas()[0]!.value = "Hello";
    t.button(word("send"))!.click();
    await t.until(word("noAnswer"));
    expect(t.text()).not.toMatch(/engine|owner|error/);
  });

  it("view and comment: reads the conversation, leaves notes, and has no way to write to the bot", async () => {
    const s = server();
    const ana = await invited(s, { choice: "view-comment", conversationId: "report" });
    const t = await tab(s, ana.link);
    await t.until("March summary: revenue up 4%.");
    expect(t.areas().map((area) => area.placeholder)).toEqual([word("note")]);
    expect(t.button(word("send"))).toBeUndefined();
    t.areas()[0]!.value = "Please use the audited figures.";
    t.button(word("noteSend"))!.click();
    await expect.poll(() => [...t.window.document.querySelectorAll(".notes li")].map((li) => li.textContent), { timeout: 5_000, interval: 20 }).toEqual(["Please use the audited figures."]);
    expect(t.text()).toContain(word("notesHint"));
    expect((await s.owner("GET", `/shares/${ana.share.id}/comments`)).comments).toHaveLength(1);
    expect(s.lines.get("report")).toHaveLength(1);
  });

  it("comment only: says the conversation is not shared and never asks for it", async () => {
    const s = server();
    const t = await tab(s, (await invited(s, { choice: "comment", conversationId: "report" })).link);
    await t.until(word("commentOnly"));
    expect(t.text()).not.toContain("March summary");
    expect(s.calls.filter((call) => call.endsWith("/messages"))).toEqual([]);
    expect(t.areas()).toHaveLength(1);
  });

  it("view only: reads, and is told there is nothing to write", async () => {
    const s = server();
    const t = await tab(s, (await invited(s, { choice: "view", conversationId: "report" })).link);
    await t.until("March summary: revenue up 4%.");
    expect(t.text()).toContain(word("viewOnly"));
    expect(t.areas()).toEqual([]);
  });

  it("shows a goal as its list and progress, and tool activity as a name only", async () => {
    const s = server();
    const ana = await invited(s, { choice: "view", conversationId: "report" });
    s.lines.get("report")!.push(
      { id: "g1", at: 2, role: "bot", kind: "goal.run", goal: { objective: "Close the March books", status: "working", done: 1, total: 3, items: [{ text: "Reconcile", status: "done" }, { text: "Review", status: "doing" }, { text: "File", status: "open" }] } },
      { id: "a1", at: 3, role: "bot", kind: "activity", toolName: "Read ledger" },
    );
    const t = await tab(s, ana.link);
    await t.until("Close the March books");
    expect(t.text()).toContain(word("goalProgress", { done: 1, total: 3 }));
    expect([...t.window.document.querySelectorAll(".goal li")].map((li) => li.textContent)).toEqual(["✓Reconcile", "▸Review", "○File"]);
    expect(t.text()).not.toContain("Read ledger");
    await s.owner("PATCH", `/shares/${ana.share.id}`, { showToolActivity: true });
    t.lookAgain();
    await t.until("Read ledger");
  });

  it("with several shares shows a list, opens one, and goes back", async () => {
    const s = server();
    await invited(s, { choice: "view", conversationId: "report" });
    const second = await invited(s, { choice: "chat", roomTitle: "Questions" });
    const t = await tab(s, second.link);
    await t.until("March report");
    expect([...t.window.document.querySelectorAll(".list button")].map((one) => one.firstChild?.textContent)).toEqual(["March report", "Room room-1"]);
    t.button("March report")!.click();
    await t.until("March summary: revenue up 4%.");
    t.button(word("back"))!.click();
    await t.until("Room room-1");
    expect(t.text()).not.toContain("March summary");
  });

  it("a used link says so, and a tab that already has its session comes straight back in", async () => {
    const s = server();
    const ana = await invited(s, { choice: "view", conversationId: "report" });
    const first = await tab(s, ana.link);
    await first.until("March summary");
    const stranger = await tab(s, ana.link);
    await stranger.until(word("linkInvalid"));
    expect(stranger.text()).not.toContain("March");
    const again = await tab(s, `${BASE}/hooks/portal`, first.jar);
    await again.until("March summary");
    // The commonest thing a client does: open the link from the e-mail a second time, in the browser that is signed in.
    const sameLink = await tab(s, ana.link, first.jar);
    await sameLink.until("March summary");
    expect(first.jar.value).not.toBe("");
    const nobody = await tab(s, `${BASE}/hooks/portal`);
    await nobody.until(word("signedOut"));
  });

  it("what the owner takes away is gone on the next look: a revoked share, then the person", async () => {
    const s = server();
    const ana = await invited(s, { choice: "view", conversationId: "report" });
    const t = await tab(s, ana.link);
    await t.until("March summary");
    await s.owner("DELETE", `/shares/${ana.share.id}`);
    t.lookAgain();
    await t.until(word("gone"));
    await t.until(word("nothingShared"));
    expect(t.text()).not.toContain("March");
    await s.owner("DELETE", `/people/${ana.person.key}`);
    const later = await tab(s, `${BASE}/hooks/portal`, t.jar);
    await later.until(word("signedOut"));
    expect(later.jar.value).toBe("");
  });

  it("follows the owner's change of choice on its next look: the way to write appears and goes", async () => {
    const s = server();
    const ana = await invited(s, { choice: "view", roomTitle: "March" });
    const t = await tab(s, ana.link);
    await t.until(word("viewOnly"));
    await s.owner("PATCH", `/shares/${ana.share.id}`, { choice: "chat" });
    t.lookAgain();
    await expect.poll(() => t.areas().map((area) => area.placeholder), { timeout: 5_000, interval: 20 }).toEqual([word("write", { assistant: "Sprout" })]);
    await s.owner("PATCH", `/shares/${ana.share.id}`, { choice: "view-comment" });
    t.lookAgain();
    await expect.poll(() => t.areas().map((area) => area.placeholder), { timeout: 5_000, interval: 20 }).toEqual([word("note")]);
    await s.owner("PATCH", `/shares/${ana.share.id}`, { choice: "comment" });
    t.lookAgain();
    await t.until(word("commentOnly"));
  });

  it("takes a link opened in a tab that already shows the page, where only what follows the # changes", async () => {
    const s = server();
    const ana = await invited(s, { choice: "view", conversationId: "report" });
    const t = await tab(s, `${BASE}/hooks/portal`);
    await t.until(word("signedOut"));
    t.window.location.hash = `#t=${ana.token}`;
    t.window.dispatchEvent(new t.window.Event("hashchange"));
    await t.until("March summary");
    expect(t.window.location.hash).toBe("");
    expect(t.jar.value).not.toBe("");
    // The same link a second time is a used one, and this tab still has its session, so it stays where it is.
    t.window.location.hash = `#t=${ana.token}`;
    t.window.dispatchEvent(new t.window.Event("hashchange"));
    await expect.poll(() => s.calls.filter((call) => call === "POST /hooks/portal/accept").length).toBe(2);
    await t.until("March summary");
    expect(t.window.location.hash).toBe("");
  });

  it("signing out ends the session on the server and forgets it in the browser", async () => {
    const s = server();
    const t = await tab(s, (await invited(s, { choice: "view", conversationId: "report" })).link);
    await t.until("March summary");
    const session = t.jar.value;
    t.button(word("signOut"))!.click();
    await t.until(word("signedOut"));
    expect(t.jar.value).toBe("");
    expect((await s.clients.portal("GET", "/shares", session, null))!.status).toBe(401);
  });

  it("does not fetch a conversation again that has not changed, and shows a change the moment there is one", async () => {
    const s = server();
    const ana = await invited(s, { choice: "view", conversationId: "report" });
    const t = await tab(s, ana.link);
    await t.until("March summary: revenue up 4%.");
    t.lookAgain();
    await expect.poll(() => s.calls.at(-1), { timeout: 5_000, interval: 20 }).toBe("GET /hooks/portal/shares/" + ana.share.id + "/messages?since");
    await expect.poll(() => JSON.parse(s.replies.at(-1)!).same, { timeout: 5_000, interval: 20 }).toBe(true);
    expect(s.replies.at(-1)).not.toContain("March summary");
    expect(t.text()).toContain("March summary: revenue up 4%.");
    s.lines.get("report")!.push({ id: "r9", at: 9, role: "bot", kind: "text", text: "April is ready too." });
    t.lookAgain();
    await t.until("April is ready too.");
  });

  it("shows the newest part of a very long conversation and says the rest is not shown", async () => {
    const s = server();
    const ana = await invited(s, { choice: "view", conversationId: "report" });
    for (let i = 0; i < 230; i++) s.lines.get("report")!.push({ id: `x${i}`, at: 10 + i, role: "bot", kind: "text", text: `line ${i}` });
    const t = await tab(s, ana.link);
    await t.until("line 229");
    expect(t.text()).toContain(word("earlier"));
    expect(t.text()).not.toContain("March summary");
    expect(t.window.document.querySelectorAll(".line").length).toBe(200);
  });
});
