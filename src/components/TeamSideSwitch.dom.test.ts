// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, Bot, Group, Task } from "@/state/store";

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  state: null as unknown,
  calls: [] as Array<[string, RequestInit | undefined]>,
  answer: null as unknown,
}));
const api = vi.hoisted(() => async (path: string, init?: RequestInit) => { fixture.calls.push([path, init]); return fixture.answer; });
vi.mock("@/state/api", () => ({ api }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, api, useStore: () => ({ state: fixture.state ?? original.initialState, dispatch: fixture.dispatch }) };
});
vi.mock("@/lib/use-media-query", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-media-query")>(), useMediaQuery: () => true }));

const { initialState } = await import("@/state/store");
const { setTeamChats } = await import("@/state/team-chats");
const { teamSideView } = await import("@/state/team-side");
const { botShowsUnread } = await import("@/lib/bot-unread");
const { forgetShownConversations, TeamAudienceLabel, TeamSideSwitch } = await import("./TeamSideSwitch");
const { BotConversations, forgetConversationLines } = await import("./bot-panel/Conversations");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ADA = { teamId: "team-acme", member: true, opened: [] as string[], person: "ada@acme.test" };
const now = Date.now();
const task = (threadId: string, title: string, extra: Partial<Task> = {}): Task => ({ threadId, title, createdAt: now - 60_000, updatedAt: now - 30_000, ...extra });
const MAIN = task("scout-main", "Shared chat", { sharedChat: true });
const OWN = task("ada-own", "Pricing notes", { private: true });
const bot = (overrides: Partial<Bot> = {}): Bot => ({
  id: "scout", threadId: "scout-main", mainThreadId: "scout-main", name: "Scout", title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "claude", model: "test" }, messages: [], tasks: [MAIN, OWN], ...overrides,
} as Bot);
const MINE = bot({ id: "mine", name: "Perseva", threadId: "mine-main", mainThreadId: "mine-main", defaultBot: { person: "ada@acme.test" } as never, tasks: [task("mine-main", "Inbox")] });
const ROOM = { id: "room-1", name: "Relaunch", threadId: "room-thread", unread: false, members: [], messages: [] } as unknown as Group;
const acme = (extra: Partial<AppState> = {}): AppState =>
  ({ ...initialState, config: { team: { id: "team-acme", name: "Acme" } }, bots: [bot(), MINE], groups: [ROOM], selectedId: "scout", activeView: "chat", ...extra }) as unknown as AppState;

let root: Root;
let host: HTMLElement;
const draw = (state: AppState, ...children: ReturnType<typeof createElement>[]) => {
  fixture.state = state;
  act(() => root.render(createElement("div", null, ...children)));
};
const sidebar = (state: AppState = acme(), compact = false) => draw(state, createElement(TeamSideSwitch, { compact }));

const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); } });
  fixture.dispatch.mockReset();
  fixture.calls.length = 0;
  fixture.answer = null;
  forgetShownConversations();
  setTeamChats(ADA);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setTeamChats(null);
  forgetConversationLines();
  vi.unstubAllGlobals();
});

describe("the Just me / Team switch at the top of a team's sidebar", () => {
  it("shows no switch, never a disabled one, when the person has one side only", () => {
    sidebar(acme({ bots: [MINE], groups: [] }));
    expect(host.querySelector('[role="radio"]')).toBeNull();
    sidebar(acme());
    expect(host.querySelector("[disabled]")).toBeNull();
  });});

describe("who can see it, by the message box", () => {
  it("shows nothing off a team", () => {
    setTeamChats(null);
    draw({ ...initialState, bots: [bot()] } as AppState, createElement(TeamAudienceLabel, { bot: bot() }));
    expect(host.innerHTML).toBe("<div></div>");
  });});

describe("each side's rows carry only that side's marks", () => {
  const rows = (bots: Bot[], side: "me" | "team") => teamSideView(bots, [ROOM], ADA, side).bots;

  it("puts no unread mark on a Just me row for something unread in the bot's shared chat", () => {
    const sharedUnread = bot({ unread: true, tasks: [{ ...MAIN, unread: true }] });
    expect(botShowsUnread(sharedUnread), "the bot as the server sent it").toBe(true);
    const [row] = rows([sharedUnread, MINE], "me");
    expect(row!.id).toBe("scout");
    expect(botShowsUnread(row!), "no private conversation there, so no mark").toBe(false);
    expect(botShowsUnread(rows([sharedUnread, MINE], "team")[0]!)).toBe(true);
  });

  it("puts no unread mark on a Team row for something unread in a private chat, and none of a run on the other side", () => {
    const privateUnread = bot({ unread: true, threadId: "ada-own", busy: true, tasks: [MAIN, { ...OWN, unread: true }] });
    const team = rows([privateUnread, MINE], "team")[0]!;
    expect(botShowsUnread(team)).toBe(false);
    expect(team.busy, "her private run is not the shared chat's").toBe(false);
    const me = rows([privateUnread, MINE], "me")[0]!;
    expect(botShowsUnread(me)).toBe(true);
    expect(me.busy).toBe(true);
  });
});

describe("a bot's own list of conversations", () => {
  const listed = (shown: Bot, state: AppState = acme()) => {
    draw(state, createElement(BotConversations, { bot: shown }));
    return [...host.querySelectorAll("[data-conversation]")].map((row) => row.getAttribute("data-conversation")).sort();
  };
  it("lists every conversation as before off a team", () => {
    setTeamChats(null);
    expect(listed(bot({ threadId: "scout-main", tasks: [task("scout-main", "First"), task("second", "Second")] }), initialState)).toEqual(["scout-main", "second"]);
    expect(host.querySelector("[data-conversations-new]")).not.toBeNull();
  });
});
