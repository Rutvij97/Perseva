// @vitest-environment happy-dom
// Copyright (c) 2026 the Perseva authors.
import { createElement } from "react";
import { act as reactAct } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HostLine } from "../../core/access/view.ts";
import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { createClients } from "../../server/core-host/clients.ts";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ api: vi.fn(), bots: [] as unknown[] }));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return { ...actual, api: (...args: unknown[]) => fx.api(...args), useStore: () => ({ state: { ...actual.initialState, bots: fx.bots as never }, dispatch: vi.fn() }) };
});
vi.mock("@/lib/copy-text", () => ({ useCopyFeedback: () => ({ state: "idle", copy: vi.fn() }) }));
const mail = vi.hoisted(() => ({ opened: [] as string[], fails: false }));
vi.mock("@/lib/app-links", async (original) => ({ ...await original<typeof import("@/lib/app-links")>(),
  openEmailDraft: async (url: string) => { mail.opened.push(url); if (mail.fails) throw new Error("no mail app"); } }));

const { ApiError } = await import("@/state/store");
const { ClientsSection } = await import("./ClientsSection");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The real owner logic behind the app's request helper, so the page is tested against what the server does. */
function backend() {
  const lines = new Map<string, HostLine[]>([["main-1", [{ id: "x1", at: 1, role: "bot", kind: "text", text: "March summary: revenue up 4%." }]]]);
  const rooms = new Set<string>();
  const world = { billing: "metered" as "metered" | "subscription", searches: true, writes: true, anyEngine: false, withholds: true, roomUnits: 500_000, linkBase: "https://desk.example.test" };
  const clients = createClients({
    dataDir: "/data", fs: memoryFs(), clock: manualClock(),
    bot: (id) => (id === "b1" ? { id, name: "Sprout" } : null),
    conversation: (_botId, threadId) => (lines.has(threadId) ? { title: threadId === "main-1" ? "Sprout" : "March report", room: rooms.has(threadId) } : undefined),
    openRoom: () => { const id = `room-${rooms.size + 1}`; rooms.add(id); lines.set(id, []); return id; },
    lines: (threadId) => lines.get(threadId) ?? [],
    busy: () => false,
    send: async () => {},
    engine: () => ({ confines: true, withholds: world.withholds, searches: world.searches, writes: world.writes, billing: world.billing }),
    anyEngine: () => world.anyEngine,
    linkBase: () => world.linkBase,
    settings: () => ({ anyEngine: world.anyEngine, roomUnitsPerDay: world.roomUnits }),
    saveSettings: (next) => { world.anyEngine = next.anyEngine; world.roomUnits = next.roomUnitsPerDay; },
    admit: () => ({ ok: true, release: () => {} }),
  });
  fx.api.mockImplementation(async (path: string, init: { method?: string; body?: string } = {}) => {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    const out = await clients.owner(method, path.slice("/api/clients".length), body);
    if (!out) throw new ApiError("Not found.", 404, {});
    if (out.status >= 400) throw new ApiError(String((out.body as { error?: string }).error), out.status, out.body as Record<string, unknown>);
    return out.body;
  });
  return { clients, world, lines };
}

let host: HTMLDivElement;
let root: Root;
const settle = async () => { for (let i = 0; i < 6; i++) await reactAct(async () => { await Promise.resolve(); }); };
async function page() {
  await reactAct(async () => { root.render(createElement(ClientsSection)); });
  await settle();
}
const q = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector);
const all = <T extends HTMLElement = HTMLElement>(selector: string) => [...host.querySelectorAll<T>(selector)];
async function type(selector: string, value: string) {
  const input = q<HTMLInputElement>(selector)!;
  await reactAct(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function choose(select: HTMLSelectElement, value: string) {
  await reactAct(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}
async function click(element: Element | null | undefined) {
  if (!element) throw new Error("nothing to click");
  await reactAct(async () => { (element as HTMLElement).click(); });
  await settle();
}
async function invite(email: string, choice?: string) {
  await type('input[name="email"]', email);
  if (choice) await choose(q<HTMLSelectElement>('select[name="choice"]')!, choice);
  await reactAct(async () => { q<HTMLFormElement>("[data-clients-invite]")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await settle();
}

beforeEach(() => {
  setLocale("en");
  fx.api.mockReset();
  fx.bots = [{ id: "b1", name: "Sprout", threadId: "main-1", tasks: [{ threadId: "task-9", title: "Old task" }, { threadId: "room-0", title: "A client's room", botApi: true }] }];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await reactAct(async () => { root.unmount(); });
  host.remove();
});

describe("the owner's clients page", () => {
  it("starts with nobody invited, the four choices, and a new room as what is shared", async () => {
    backend();
    await page();
    expect(q("[data-clients-empty]")!.textContent).toBe("Nobody is invited yet.");
    expect([...q<HTMLSelectElement>('select[name="choice"]')!.options].map((option) => option.textContent)).toEqual(["View", "Comment", "View and comment", "Chat with the bot"]);
    expect([...q<HTMLSelectElement>('select[name="target"]')!.options].map((option) => option.textContent)).toEqual(["A new room for this client", "The bot's main conversation", "Old task"]);
    expect(q<HTMLSelectElement>('select[name="target"]')!.value).toBe("new");
  });

  it("invites a client to a room of their own and shows the link once, to be sent by the owner", async () => {
    const { clients } = backend();
    await page();
    await invite("ana@client.test", "chat");
    const link = q("[data-clients-link] code")!.textContent!;
    expect(link).toMatch(/^https:\/\/desk\.example\.test\/hooks\/portal#t=[\w-]{40,}$/);
    expect(q("[data-clients-link]")!.textContent).toContain("Invitation link for ana@client.test");
    expect(q("[data-clients-link]")!.textContent).toContain("It works once");
    expect(q('[data-clients-person="ana@client.test"]')!.textContent).toContain("Has not opened a link yet");
    expect(q('[data-clients-person="ana@client.test"]')!.textContent).toContain("A link is waiting to be opened");
    expect(q<HTMLInputElement>('input[name="email"]')!.value).toBe("");
    expect((await clients.portal("POST", "/accept", "", { token: link.split("#t=")[1] }))!.status).toBe(200);
  });

  it("offers chat only in a new room, and warns before a whole conversation is shown", async () => {
    backend();
    await page();
    const choice = () => q<HTMLSelectElement>('select[name="choice"]')!;
    await choose(choice(), "chat");
    await choose(q<HTMLSelectElement>('select[name="target"]')!, "main-1");
    expect(choice().value).toBe("view-comment");
    expect([...choice().options].find((option) => option.value === "chat")!.disabled).toBe(true);
    expect(q("[data-clients-chat-blocked]")!.textContent).toContain("Chat is offered only in a room made for the client.");
    expect(q("[data-clients-whole-warning]")!.textContent).toContain("whole conversation");
    await choose(choice(), "comment");
    expect(q("[data-clients-whole-warning]")).toBeNull();
  });

  it("on a subscription engine points at the setting below, and turning it on offers chat", async () => {
    const { world } = backend();
    world.billing = "subscription";
    await page();
    expect(q("[data-clients-chat-blocked]")!.textContent).toContain("pay-per-use AI");
    expect(q("[data-clients-settings]")!.textContent).toContain("Read your provider's terms before turning this on.");
    await click(q('[data-clients-settings] [role="switch"]'));
    expect(world.anyEngine).toBe(true);
    expect(q('[data-clients-settings] [role="switch"]')!.getAttribute("aria-checked")).toBe("true");
    expect(q("[data-clients-chat-blocked]")).toBeNull();
    expect([...q<HTMLSelectElement>('select[name="choice"]')!.options].find((option) => option.value === "chat")!.disabled).toBe(false);
    await invite("ana@client.test", "chat");
    expect(q("[data-clients-share]")!.querySelector("select")!.value).toBe("chat");
    await click(q('[data-clients-settings] [role="switch"]'));
    expect(q("[data-clients-chat-blocked]")!.textContent).toContain("pay-per-use AI");
  });

  it("changes a share's choice at once, shows tool names on request, and stops sharing", async () => {
    const { clients } = backend();
    await page();
    await invite("ana@client.test", "chat");
    const share = () => q("[data-clients-share]")!;
    const state = () => clients.state().shares.find((one) => one.revokedAt === undefined);
    await choose(share().querySelector("select")!, "comment");
    expect(state()!.can).toEqual({ view: false, comment: true, chat: false });
    expect(share().textContent).toContain("Leaves notes for you. Does not see the conversation.");
    expect(share().querySelector('[role="switch"]')).toBeNull();
    await choose(share().querySelector("select")!, "view");
    await click(share().querySelector('[role="switch"]'));
    expect(state()!.showToolActivity).toBe(true);
    await click(share().querySelector("[data-clients-revoke]"));
    expect(q("[data-clients-share]")).toBeNull();
    expect(state()).toBeUndefined();
  });

  it("lets the owner keep a chat room's bot from the web and from writing files, and give them back", async () => {
    const { clients, world } = backend();
    await page();
    await invite("ana@client.test", "chat");
    const share = () => q("[data-clients-share]")!;
    const tool = (name: string) => share().querySelector<HTMLElement>(`[data-clients-room-tool="${name}"] [role="switch"]`)!;
    const state = () => clients.state().shares.find((one) => one.revokedAt === undefined)!;
    expect(share().querySelector('[data-clients-room-tool="web"]')!.textContent).toBe("The bot may search the web for them");
    expect(share().querySelector('[data-clients-room-tool="files"]')!.textContent).toBe("The bot may write files in this room's folder");
    expect([tool("web").getAttribute("aria-checked"), tool("files").getAttribute("aria-checked")]).toEqual(["true", "true"]);

    await click(tool("web"));
    expect(state().off).toEqual(["web"]);
    expect([tool("web").getAttribute("aria-checked"), tool("files").getAttribute("aria-checked")]).toEqual(["false", "true"]);
    await click(tool("files"));
    expect(state().off).toEqual(["web", "files"]);
    await click(tool("web"));
    expect(state().off).toEqual(["files"]);
    expect([tool("web").getAttribute("aria-checked"), tool("files").getAttribute("aria-checked")]).toEqual(["true", "false"]);

    // An engine that cannot be kept from a tool: the owner is told, and the switch stays where it was.
    world.withholds = false;
    await click(tool("web"));
    expect(state().off).toEqual(["files"]);
    expect(tool("web").getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).toContain("cannot be kept from a room's tools");

    // The switches belong to a room where the bot answers: a share that only shows or takes notes has none.
    world.withholds = true;
    await choose(share().querySelector("select")!, "view");
    expect(share().querySelector("[data-clients-room-tool]")).toBeNull();
  });

  it("says so, and offers no switch for it, where the bot's AI has no web search in a client's room at all", async () => {
    const { clients, world } = backend();
    world.searches = false;
    await page();
    await invite("ana@client.test", "chat");
    const share = () => q("[data-clients-share]")!;
    const web = () => share().querySelector<HTMLButtonElement>('[data-clients-room-tool="web"] [role="switch"]')!;
    expect(share().querySelector('[data-clients-room-tool="web"]')!.textContent).toBe("This bot's AI has no web search in a client's room.");
    expect(web().getAttribute("aria-checked")).toBe("false");
    expect(web().disabled).toBe(true);
    await click(web());
    expect(clients.state().shares[0]!.off ?? []).toEqual([]);
    // Writing files is still the owner's to allow or not.
    const files = share().querySelector<HTMLButtonElement>('[data-clients-room-tool="files"] [role="switch"]')!;
    expect(files.disabled).toBe(false);
    await click(files);
    expect(clients.state().shares[0]!.off).toEqual(["files"]);
  });

  it("says so, and offers no switch for it, where the bot's AI cannot write files in a client's room at all", async () => {
    const { clients, world } = backend();
    world.writes = false;
    await page();
    await invite("ana@client.test", "chat");
    const share = () => q("[data-clients-share]")!;
    const files = () => share().querySelector<HTMLButtonElement>('[data-clients-room-tool="files"] [role="switch"]')!;
    expect(share().querySelector('[data-clients-room-tool="files"]')!.textContent).toBe("This bot's AI cannot write files in a client's room.");
    expect(files().getAttribute("aria-checked")).toBe("false");
    expect(files().disabled).toBe(true);
    await click(files());
    expect(clients.state().shares[0]!.off ?? []).toEqual([]);
    expect(share().querySelector('[data-clients-room-tool="web"]')!.textContent).toBe("The bot may search the web for them");
  });

  it("opens on the conversation the person asked to share from its menu, once", async () => {
    backend();
    const { askToShare, takeShareAsk } = await import("@/lib/client-share-ask");
    askToShare("b1", "main-1");
    await page();
    expect(q<HTMLSelectElement>('select[name="target"]')!.value).toBe("main-1");
    expect(q('input[name="roomTitle"]')).toBeNull();
    expect(takeShareAsk()).toBeNull();
    await reactAct(async () => root.unmount());
    root = createRoot(host);
    await page();
    expect(q<HTMLSelectElement>('select[name="target"]')!.value).toBe("new");
  });

  it("opens on a new room when what was asked for cannot be shared or is not there", async () => {
    backend();
    const { askToShare } = await import("@/lib/client-share-ask");
    askToShare("b1", "no-such-conversation");
    await page();
    expect(q<HTMLSelectElement>('select[name="target"]')!.value).toBe("new");
    await reactAct(async () => root.unmount());
    root = createRoot(host);
    askToShare("gone-bot", "main-1");
    await page();
    expect(q<HTMLSelectElement>('select[name="bot"]')!.value).toBe("b1");
    expect(q<HTMLSelectElement>('select[name="target"]')!.value).toBe("new");
  });

  it("shows the owner exactly what the client is sent, and the notes the client left", async () => {
    const { clients } = backend();
    await page();
    await choose(q<HTMLSelectElement>('select[name="target"]')!, "main-1");
    await invite("ana@client.test", "view-comment");
    const token = q("[data-clients-link] code")!.textContent!.split("#t=")[1]!;
    const session = ((await clients.portal("POST", "/accept", "", { token }))!.body as { session: string }).session;
    const shareId = clients.state().shares[0]!.id;
    await clients.portal("POST", `/shares/${shareId}/comments`, session, { text: "Please use the audited figures." });
    await clients.portal("GET", `/shares/${shareId}/messages`, session, null);
    await click(q('button[aria-label="Refresh"]'));
    expect(q("[data-clients-share]")!.textContent).toContain("Notes (1)");
    expect(q("[data-clients-share]")!.textContent).toContain("Last read");
    expect(q('[data-clients-person="ana@client.test"]')!.textContent).toContain("Signed in: 1");
    await click(q('[data-clients-disclosure="preview"] button'));
    expect(q('[data-clients-disclosure="preview"]')!.textContent).toContain("Sprout: March summary: revenue up 4%.");
    await click(q('[data-clients-disclosure="notes"] button'));
    expect(q('[data-clients-disclosure="notes"]')!.textContent).toContain("Please use the audited figures.");
  });

  it("makes a fresh link, signs a person out everywhere, and removes them only after a second yes", async () => {
    const { clients } = backend();
    await page();
    await invite("ana@client.test");
    const first = q("[data-clients-link] code")!.textContent!;
    const session = ((await clients.portal("POST", "/accept", "", { token: first.split("#t=")[1] }))!.body as { session: string }).session;
    await click(q("[data-clients-new-link]"));
    expect(q("[data-clients-link] code")!.textContent).not.toBe(first);
    expect(q<HTMLButtonElement>("[data-clients-sign-out]")!.disabled).toBe(false);
    await click(q("[data-clients-sign-out]"));
    expect((await clients.portal("GET", "/shares", session, null))!.status).toBe(401);
    expect(q<HTMLButtonElement>("[data-clients-sign-out]")!.disabled).toBe(true);
    await click(q("[data-clients-remove]"));
    expect(q('[role="alertdialog"]')!.textContent).toContain("Remove ana@client.test?");
    expect(clients.state().people[0]!.removedAt).toBeUndefined();
    await click(q("[data-clients-remove-yes]"));
    expect(q("[data-clients-person]")).toBeNull();
    expect(q("[data-clients-empty]")).not.toBeNull();
  });

  it("saves the daily limit of a room when the field is left, and ignores what is not a whole number", async () => {
    const { world } = backend();
    await page();
    const field = () => q<HTMLInputElement>('input[name="roomLimit"]')!;
    expect(field().value).toBe("500000");
    await type('input[name="roomLimit"]', "250000");
    await reactAct(async () => { field().dispatchEvent(new Event("focusout", { bubbles: true })); });
    await settle();
    expect(world.roomUnits).toBe(250_000);
    await type('input[name="roomLimit"]', "abc");
    expect(field().value).toBe("");
  });

  it("says in plain words when an invitation is refused, and keeps what was typed", async () => {
    backend();
    await page();
    await invite("not-an-address@x");
    expect(q("[data-clients-failed]")!.textContent).toContain("That did not work: That is not an email address.");
    expect(q<HTMLInputElement>('input[name="email"]')!.value).toBe("not-an-address@x");
    expect(q("[data-clients-link]")).toBeNull();
  });

  it("keeps a record the owner can open, newest first, in words", async () => {
    backend();
    await page();
    await invite("ana@client.test");
    await click(q("[data-clients-new-link]"));
    await click(q('[data-clients-disclosure="record"] button'));
    expect(all('[data-clients-disclosure="record"] li').map((li) => li.querySelector("span")!.textContent)).toEqual(["New link made · ana@client.test", "Invited · ana@client.test"]);
  });

  it("is in the reader's language", async () => {
    backend();
    setLocale("de");
    await page();
    expect(q("[data-clients-empty]")!.textContent).toBe("Noch ist niemand eingeladen.");
    expect([...q<HTMLSelectElement>('select[name="choice"]')!.options].map((option) => option.textContent)).toEqual(["Ansehen", "Kommentieren", "Ansehen und kommentieren", "Mit dem Bot schreiben"]);
  });

  it("warns in plain words when the link would travel unencrypted, and says nothing when it would not", async () => {
    const { world } = backend();
    await page();
    await invite("ana@client.test");
    expect(q("[data-clients-link-insecure]")).toBeNull();
    expect(q("[data-clients-mail]")).not.toBeNull();
    world.linkBase = "http://desk.example.test";
    await click(q("[data-clients-new-link]"));
    expect(q("[data-clients-link-insecure]")!.textContent).toContain("This link is not encrypted.");
    // A link that must not travel as it is, is not offered for an email either.
    expect(q("[data-clients-mail]")).toBeNull();
  });

  it("opens a draft in the owner's own mail app, to the client alone, with the link in it, and sends nothing itself", async () => {
    mail.opened.length = 0; mail.fails = false;
    backend();
    await page();
    await invite("ana@client.test", "chat");
    const link = q("[data-clients-link] code")!.textContent!;
    const before = fx.api.mock.calls.length;
    await click(q("[data-clients-mail]"));
    expect(mail.opened).toHaveLength(1);
    const draft = new URL(mail.opened[0]!);
    expect(draft.protocol).toBe("mailto:");
    expect(decodeURIComponent(draft.pathname)).toBe("ana@client.test");
    expect([...draft.searchParams.keys()]).toEqual(["subject", "body"]);
    expect(draft.searchParams.get("subject")).toBe("A page I am sharing with you");
    expect(draft.searchParams.get("body")).toContain(link);
    expect(draft.searchParams.get("body")).toContain("works once and for seven days");
    expect(fx.api.mock.calls.length, "the server is not asked to send anything").toBe(before);
    expect(q("[data-clients-mail-failed]")).toBeNull();

    mail.fails = true;
    await click(q("[data-clients-mail]"));
    expect(q("[data-clients-mail-failed]")!.textContent).toBe("Your mail app did not open. Copy the link and send it yourself.");
  });
});
