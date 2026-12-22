// @vitest-environment happy-dom
// Copyright (c) 2026 the Perseva authors.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ClientPerson, ClientShare } from "@/lib/clients";
import { setLocale } from "@/lib/i18n";

const world = vi.hoisted(() => ({ admin: true as boolean | null, people: [] as unknown[], fails: false, reads: 0 }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => world.admin }));
vi.mock("@/lib/clients", async (original) => ({ ...await original<typeof import("@/lib/clients")>(),
  clientsApi: { people: async () => { world.reads += 1; if (world.fails) throw new Error("Only the owner can see clients."); return world.people; } } }));
import { CLIENT_SEEN_EVERY_MS, ClientSeenNote } from "./ClientSeenNote";

const share = (conversationId: string, seenAt?: number): ClientShare => ({ id: `${conversationId}-${seenAt ?? 0}`, botId: "b", conversationId, room: false, showToolActivity: false, title: "", botName: "Sprout", notes: 0, ...(seenAt ? { seenAt } : {}) });
const person = (email: string, shares: ClientShare[], name?: string): ClientPerson => ({ key: email, email, ...(name ? { name } : {}), invitedAt: 1, shares, sessions: 0, linkWaiting: false });

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  setLocale("en");
  Object.assign(world, { admin: true, people: [], fails: false, reads: 0 });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const show = async (threadId: string) => { await act(async () => { root.render(createElement(ClientSeenNote, { threadId })); }); await act(async () => { await Promise.resolve(); }); };
const note = () => container.querySelector("[data-client-seen]");

describe("the line on a conversation that is shared with a client", () => {
  it("names who it is shared with and when each last read it, for the owner", async () => {
    const at = Date.UTC(2026, 10, 14, 12, 4);
    world.people = [person("ana@client.test", [share("t1", at)], "Ana Rao"), person("raj@other.test", [share("t1")]), person("eve@else.test", [share("t2", at)])];
    await show("t1");
    expect(note()?.getAttribute("role")).toBe("note");
    const text = note()!.textContent!;
    expect(text).toContain("Shared with a client.");
    expect(text).toMatch(/Ana Rao last read it .*2026/);
    expect(text).toContain("raj@other.test has not opened it yet");
    expect(text).not.toContain("eve@else.test");
  });

  it("names three and counts the rest", async () => {
    world.people = ["a", "b", "c", "d", "e"].map((name) => person(`${name}@client.test`, [share("t1")]));
    await show("t1");
    expect(note()!.textContent).toContain("and 2 more");
    expect(note()!.querySelectorAll("span")).toHaveLength(5);
  });

  it("shows nothing on a conversation nobody shares, to anyone who is not the owner or an admin, or when the server will not say", async () => {
    world.people = [person("ana@client.test", [share("t2", 5)])];
    await show("t1");
    expect(note()).toBeNull();
    world.admin = false;
    world.reads = 0;
    await show("t2");
    expect(note()).toBeNull();
    expect(world.reads, "a member never asks").toBe(0);
    world.admin = true;
    world.fails = true;
    await show("t2");
    expect(note()).toBeNull();
    // A server that answers with something that is not a list of people: still no line, and nothing thrown.
    world.fails = false;
    const unhandled: unknown[] = [];
    const caught = (reason: unknown) => { unhandled.push(reason); };
    process.on("unhandledRejection", caught);
    for (const odd of [undefined, null, {}, "people"]) {
      world.people = odd as never;
      await show("t1");
      await show("t2");
      expect(note()).toBeNull();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off("unhandledRejection", caught);
    expect(unhandled).toEqual([]);
  });

  it("follows the conversation that is open, and reads again each minute while the window is in view", async () => {
    world.people = [person("ana@client.test", [share("t1")], "Ana")];
    await show("t1");
    expect(note()!.textContent).toContain("Ana has not opened it yet");
    world.people = [person("ana@client.test", [share("t1", Date.UTC(2026, 10, 14, 9, 0))], "Ana")];
    await act(async () => { vi.advanceTimersByTime(CLIENT_SEEN_EVERY_MS); await Promise.resolve(); });
    expect(note()!.textContent).toContain("Ana last read it");
    await show("t2");
    expect(note()).toBeNull();
  });
});
