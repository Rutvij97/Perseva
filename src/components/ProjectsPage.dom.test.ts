// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ calls: [] as Array<{ path: string; method: string; body?: any }>, projects: [] as unknown[], answer: (_path: string, _method: string, _body?: any): unknown => ({}) }));
vi.mock("@/state/api", () => ({
  api: vi.fn(async (path: string, init?: RequestInit) => {
    const call = { path, method: init?.method ?? "GET", ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) };
    server.calls.push(call);
    // The page reads the list when it opens and whenever it is told the projects changed.
    if (call.path === "/api/work-projects" && call.method === "GET") return { projects: server.projects };
    return server.answer(call.path, call.method, call.body);
  }),
}));
vi.mock("@/lib/live-events", () => ({ listenLiveFrames: () => () => {} }));
vi.mock("./Avatar", () => ({ BotAvatar: ({ bot }: { bot: { id: string } }) => createElement("i", { "data-avatar": bot.id }) }));

import { focusWorkProject, nameWorkProject, setWorkProjects, type WorkProject } from "@/lib/work-projects";
import { initialState, StoreContext, type AppState, type Bot, type Group } from "@/state/store";
import { ProjectsPage } from "./ProjectsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bot = (id: string, name: string, extra: Partial<Bot> = {}) => ({ id, name, threadId: `${id}-main`, unread: false, tasks: [], ...extra }) as unknown as Bot;
const nova = bot("nova", "Nova", { tasks: [{ threadId: "t-email", title: "Announcement email", createdAt: 1, updatedAt: 9, unread: true }] as Bot["tasks"] });
const atlas = bot("atlas", "Atlas");
const forge = bot("forge", "Forge");
const project = (over: Partial<WorkProject> = {}): WorkProject => ({
  id: "project-0001", name: "Spring launch", emoji: "🚀", description: "Everything for the April release.", instructions: "Prices are in US dollars.",
  botIds: ["nova", "atlas"], notes: {}, threads: [{ threadId: "t-email", botId: "nova", startedAt: 5 }], files: [{ name: "launch-plan.md", bytes: 79, modifiedAt: 1 }], ...over,
});
const huddle = { id: "g1", threadId: "g1-thread", name: "Spring launch Huddle", memberIds: ["nova", "atlas"], unread: true, messages: [] } as unknown as Group;

let root: Root;
const dispatch = vi.fn();
const mount = (projects: WorkProject[], groups: Group[] = [], bots: Bot[] = [nova, atlas, forge]) => act(async () => {
  server.projects = projects;
  setWorkProjects({ projects, loaded: true, refused: false, error: null });
  root.render(createElement(StoreContext.Provider,
    { value: { state: { ...initialState, bots, groups } as AppState, dispatch, flushBotPatches: vi.fn(), refreshInstances: vi.fn(), refreshModels: vi.fn() } as never }, createElement(ProjectsPage)));
});
const click = (selector: string) => act(async () => { document.querySelector<HTMLElement>(selector)!.click(); });
const text = (selector: string) => document.querySelector(selector)?.textContent ?? null;
const wrote = () => server.calls.filter((call) => call.method !== "GET");

beforeEach(() => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  server.calls = [];
  server.answer = () => ({});
  dispatch.mockReset();
  focusWorkProject(null);
  vi.stubGlobal("confirm", () => true);
});
afterEach(() => {
  act(() => root.unmount());
  setWorkProjects({ projects: [], loaded: false, refused: false, error: null, focus: null, naming: false });
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("the list of projects", () => {
  it("is a page titled Projects, each project with its picture, what it is for and its bots", async () => {
    await mount([project(), project({ id: "project-0002", name: "Harbor Supply", emoji: undefined, description: "", botIds: ["forge"], threads: [], huddleGroupId: "g9" })]);
    expect(text("main[data-projects-page] h1")).toBe("Projects");
    const rows = [...document.querySelectorAll<HTMLElement>("[data-project]")];
    expect(rows.map((row) => row.dataset.project)).toEqual(["project-0001", "project-0002"]);
    expect(rows[0]!.textContent).toContain("🚀");
    expect(rows[0]!.textContent).toContain("Everything for the April release.");
    expect(rows[1]!.textContent, "with no description, how many bots and chats, its Huddle counted").toContain("Bots: 1 · Chats: 1");
    expect([...rows[0]!.querySelectorAll("[data-avatar]")].map((face) => face.getAttribute("data-avatar"))).toEqual(["nova", "atlas"]);
    expect(document.querySelector("[data-projects-name]"), "the field for a name waits for New project").toBeNull();
  });

  it("names a new project from New project, and opens it once made", async () => {
    await mount([project()]);
    await click("[data-projects-new]");
    const field = document.querySelector<HTMLInputElement>("[data-projects-name] input")!;
    expect(field).not.toBeNull();
    server.answer = (path, method) => (path === "/api/work-projects" && method === "POST" ? { project: project({ id: "project-0003", name: "Billing desk", botIds: [], threads: [], files: [] }) } : {});
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Billing desk");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click('[data-projects-name] button[type="submit"]');
    expect(wrote()).toContainEqual({ path: "/api/work-projects", method: "POST", body: { name: "Billing desk" } });
  });

  it("keeps the name field for New project, or for when the page was opened to make one", async () => {
    await mount([]);
    expect(document.querySelector("[data-projects-name]")).toBeNull();
    expect(text("[data-projects-empty]")).toContain("No projects yet.");
    await mount([project()]);
    expect(document.querySelector("[data-projects-name]")).toBeNull();
    await act(async () => { nameWorkProject(); });
    expect(document.querySelector("[data-projects-name]")).not.toBeNull();
  });
});

describe("one project", () => {
  const open = async (one: WorkProject, groups: Group[] = []) => { await mount([one], groups); await click(`[data-project="${one.id}"]`); };

  it("opens on its chats: the Huddle first, then each conversation with its bot, and a way back to the list", async () => {
    await open(project({ huddleGroupId: "g1" }), [huddle]);
    expect(text("[data-project-title]")).toBe("Spring launch");
    expect([...document.querySelectorAll<HTMLElement>("[data-project-tab]")].map((tab) => `${tab.dataset.projectTab}${tab.getAttribute("aria-selected") === "true" ? "*" : ""}:${tab.textContent}`))
      .toEqual(["chats*:Chats", "bots:Bots · 2", "files:Files · 1", "instructions:Instructions"]);
    const first = document.querySelector<HTMLElement>("[data-project-huddle]")!;
    expect(first.dataset.projectHuddle).toBe("g1");
    expect(first.textContent).toContain("Huddle");
    expect(first.textContent).toContain("One chat with 2 bots");
    expect(first.querySelector("[data-project-chat-unread]"), "the Huddle has something unread").not.toBeNull();
    const chat = document.querySelector<HTMLElement>('[data-project-chat="t-email"]')!;
    expect(chat.textContent).toContain("Announcement email");
    expect(chat.textContent).toContain("Nova");
    expect(chat.querySelector("[data-project-chat-unread]")).not.toBeNull();
    await click('[aria-label="All projects"]');
    expect(text("main[data-projects-page] h1")).toBe("Projects");
  });

  it("opens the Huddle and a conversation where they are", async () => {
    await open(project({ huddleGroupId: "g1" }), [huddle]);
    await click("[data-project-huddle]");
    expect(dispatch).toHaveBeenLastCalledWith({ type: "select", id: "g1" });
    dispatch.mockClear();
    await click('[data-project-chat="t-email"]');
    expect(dispatch.mock.calls, "one step: the conversation, which shows its bot").toEqual([[{ type: "switchTask", botId: "nova", threadId: "t-email" }]]);
  });

  it("makes the Huddle the first time it is opened: a group chat of the project's bots, named for it, then kept as the project's", async () => {
    server.answer = (path, method) => (path === "/api/groups" && method === "POST" ? { group: huddle } : { project: project({ huddleGroupId: "g1" }) });
    await open(project());
    expect(text("[data-project-huddle]")).toContain("Start one chat with all 2 bots of this project");
    await click("[data-project-huddle]");
    expect(wrote()).toEqual([
      { path: "/api/groups", method: "POST", body: { name: "Spring launch Huddle", memberIds: ["nova", "atlas"] } },
      { path: "/api/work-projects/project-0001/huddle", method: "PUT", body: { groupId: "g1" } },
    ]);
    expect(dispatch).toHaveBeenCalledWith({ type: "groupPatched", group: huddle });
    expect(dispatch).toHaveBeenLastCalledWith({ type: "select", id: "g1" });
  });

  it("never deletes the room when linking it fails: by then it may hold messages", async () => {
    server.answer = (path, method) => {
      if (path === "/api/groups" && method === "POST") return { group: huddle };
      if (path.endsWith("/huddle")) throw new Error("this project already has a Huddle");
      return { projects: [] };
    };
    await open(project());
    await click("[data-project-huddle]");
    expect(wrote().some((call) => call.method === "DELETE")).toBe(false);
    expect(dispatch.mock.calls.some(([action]) => action.type === "deleteGroup")).toBe(false);
    expect(dispatch.mock.calls.some(([action]) => action.type === "select"), "and it opens nothing").toBe(false);
  });

  it("asks for a bot before a Huddle can open, and makes none for a project with no bot", async () => {
    await open(project({ botIds: [] }));
    const row = document.querySelector<HTMLButtonElement>("[data-project-huddle]")!;
    expect(row.disabled).toBe(true);
    expect(row.textContent).toContain("Add a bot to open a Huddle");
    await click("[data-project-huddle]");
    expect(wrote()).toEqual([]);
  });

  it("treats a Huddle whose group chat is gone as none, ready to be opened again", async () => {
    await open(project({ huddleGroupId: "gone" }), []);
    expect(document.querySelector<HTMLElement>("[data-project-huddle]")!.dataset.projectHuddle).toBe("new");
  });

  it("starts a new chat at once with a project's only bot, and asks which bot when there are several", async () => {
    server.answer = () => ({ threadId: "t-new", botId: "nova" });
    await open(project({ botIds: ["nova"] }));
    await click("[data-project-new-chat]");
    expect(wrote()).toEqual([{ path: "/api/work-projects/project-0001/conversations", method: "POST", body: { botId: "nova" } }]);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "switchTask", botId: "nova", threadId: "t-new" });
    server.calls = [];
    await act(async () => { focusWorkProject(null); });
    await open(project());
    await click("[data-project-new-chat]");
    expect(wrote()).toEqual([]);
    expect(document.querySelector('[data-project-tab="bots"]')!.getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector("[data-project-bots]")).not.toBeNull();
  });

  it("drops the answer to a chat that was being started once the person has left that project", async () => {
    let answer!: (opened: { threadId: string; botId: string }) => void;
    server.answer = (path) => (path.endsWith("/conversations") ? new Promise((resolve) => { answer = resolve; }) : {});
    await open(project({ threads: [] }));
    await click('[data-project-tab="bots"]');
    await click('[data-project-bot="nova"]');
    await click('[data-project-bot="nova"]');
    expect(wrote().filter((call) => call.path.endsWith("/conversations")), "a second press on the row that is starting asks nothing more").toHaveLength(1);
    await click('[aria-label="All projects"]');
    dispatch.mockClear();
    await act(async () => { answer({ threadId: "t-late", botId: "nova" }); });
    expect(dispatch.mock.calls.some(([action]) => action.type === "switchTask"), "the late answer pulls nobody back").toBe(false);
  });

  it("puts a bot added to the project into its Huddle too, and takes one removed out of it", async () => {
    // The Huddle is given the bots the server says the project now has, not what this page had drawn.
    server.answer = (path, method) => ({ project: project({ huddleGroupId: "g1", botIds: path.endsWith("/forge") && method === "PUT" ? ["nova", "atlas", "forge", "scout"] : ["nova"] }) });
    await open(project({ huddleGroupId: "g1" }), [huddle]);
    await click('[data-project-tab="bots"]');
    await click("[data-project-manage]");
    await click('[data-project-add-bot="forge"]');
    expect(wrote()).toContainEqual({ path: "/api/work-projects/project-0001/bots/forge", method: "PUT", body: {} });
    expect(dispatch).toHaveBeenLastCalledWith({ type: "patchGroup", groupId: "g1", patch: { memberIds: ["nova", "atlas", "forge", "scout"] } });
    await click('[data-project-remove-bot="atlas"]');
    expect(wrote()).toContainEqual({ path: "/api/work-projects/project-0001/bots/atlas", method: "DELETE" });
    expect(dispatch).toHaveBeenLastCalledWith({ type: "patchGroup", groupId: "g1", patch: { memberIds: ["nova"] } });
  });

  it("shows its files and instructions under their own tabs, and beside the chats where the window is wide", async () => {
    await open(project());
    const glance = document.querySelector<HTMLElement>("[data-project-glance]")!;
    expect(glance.textContent).toContain("Prices are in US dollars.");
    expect(glance.textContent).toContain("launch-plan.md");
    await click('[data-project-tab="files"]');
    expect(text("[data-project-files]")).toContain("launch-plan.md");
    expect(document.querySelector("[data-project-add-files]")).not.toBeNull();
    expect(document.querySelector("[data-project-glance]"), "only beside the chats").toBeNull();
    await click('[data-project-tab="instructions"]');
    expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Instructions"]')!.value).toBe("Prices are in US dollars.");
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Name"]')!.value).toBe("Spring launch");
    expect(text("[data-projects-limit]")).toContain("its own built-in browser and its own Linux computers");
  });

  it("deletes a project and leaves its Huddle alone, having said it goes back to the sidebar as a group chat", async () => {
    const asked: string[] = [];
    vi.stubGlobal("confirm", (message: string) => { asked.push(message); return true; });
    await open(project({ huddleGroupId: "g1" }), [huddle]);
    await click('[data-project-tab="instructions"]');
    await click("[data-project-delete]");
    expect(asked).toEqual(["Delete the project Spring launch? Its Huddle is kept and goes back to the sidebar as a group chat. Its other conversations and its files are kept too."]);
    expect(wrote()).toEqual([{ path: "/api/work-projects/project-0001", method: "DELETE" }]);
    expect(dispatch.mock.calls.some(([action]) => action.type === "deleteGroup"), "a project's deletion never deletes a group chat").toBe(false);
    expect(text("main[data-projects-page] h1"), "back at the list").toBe("Projects");
  });

  it("deletes nothing when the person says no, and no group chat for a project without a Huddle", async () => {
    vi.stubGlobal("confirm", () => false);
    await open(project());
    await click('[data-project-tab="instructions"]');
    await click("[data-project-delete]");
    expect(wrote()).toEqual([]);
    vi.stubGlobal("confirm", () => true);
    await click("[data-project-delete]");
    expect(wrote()).toEqual([{ path: "/api/work-projects/project-0001", method: "DELETE" }]);
    expect(dispatch.mock.calls.some(([action]) => action.type === "deleteGroup")).toBe(false);
  });
});
