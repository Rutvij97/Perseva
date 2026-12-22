import { describe, expect, it } from "vitest";

import type { Bot, Group } from "@/state/store";
import { huddleName, huddleOf, listedGroups, projectChats } from "./project-chats";

const group = (id: string, extra: Partial<Group> = {}) => ({ id, name: id, memberIds: ["nova", "atlas"], ...extra }) as Group;
const bot = (id: string, extra: Partial<Bot> = {}) => ({ id, name: id, threadId: `${id}-main`, unread: false, tasks: [], ...extra }) as unknown as Bot;

describe("a project's Huddle", () => {
  it("is the group chat the project names, while that chat exists", () => {
    const groups = [group("g1"), group("g2")];
    expect(huddleOf({ huddleGroupId: "g2" }, groups)?.id).toBe("g2");
    expect(huddleOf({ huddleGroupId: "gone" }, groups)).toBeUndefined();
    expect(huddleOf({}, groups)).toBeUndefined();
    expect(huddleOf({ huddleGroupId: "dm" }, [group("dm", { dm: true })]), "a direct-message channel is no Huddle").toBeUndefined();
  });

  it("is named for its project, within what a group chat's name may hold", () => {
    expect(huddleName("Spring launch")).toBe("Spring launch Huddle");
    expect(huddleName("x".repeat(200)).length).toBe(100);
  });
});

describe("a project's chats", () => {
  const nova = bot("nova", { tasks: [{ threadId: "t-old", title: "Announcement email", createdAt: 1, updatedAt: 50 }, { threadId: "t-new", title: "", createdAt: 2, updatedAt: 90, unread: true }, { threadId: "t-arch", title: "Old", createdAt: 3, archivedAt: 4 }] as Bot["tasks"] });
  const atlas = bot("atlas", { threadId: "t-open", unread: true, busy: true, tasks: [{ threadId: "t-open", title: "Pricing table check", createdAt: 5, updatedAt: 70 }] as Bot["tasks"] });
  const project = { threads: [{ threadId: "t-old", botId: "nova" }, { threadId: "t-new", botId: "nova", startedAt: 10 }, { threadId: "t-arch", botId: "nova" }, { threadId: "t-open", botId: "atlas" }, { threadId: "t-gone", botId: "nova" }, { threadId: "t-x", botId: "deleted" }] };

  it("lists the conversations that still exist, newest first, each with its bot", () => {
    expect(projectChats(project, [nova, atlas]).map((chat) => [chat.threadId, chat.bot.id, chat.title])).toEqual([["t-new", "nova", "nova"], ["t-open", "atlas", "Pricing table check"], ["t-old", "nova", "Announcement email"]]);
  });

  it("leaves out an archived conversation, a deleted one and a deleted bot's", () => {
    const listed = projectChats(project, [nova, atlas]).map((chat) => chat.threadId);
    for (const gone of ["t-arch", "t-gone", "t-x"]) expect(listed).not.toContain(gone);
  });

  it("says which are unread and which a bot is working in, from the open conversation or the listed one", () => {
    const chats = Object.fromEntries(projectChats(project, [nova, atlas]).map((chat) => [chat.threadId, [chat.unread, chat.working]]));
    expect(chats).toEqual({ "t-new": [true, false], "t-open": [true, true], "t-old": [false, false] });
  });
});

describe("the group chats the sidebar lists itself", () => {
  const groups = [group("g1"), group("g2"), group("dm", { dm: true })];
  const shown = (over: Partial<Parameters<typeof listedGroups>[1]> = {}) => ({ loaded: true, refused: false, error: null, projects: [{ huddleGroupId: "g1" }, {}], ...over });

  it("are the ones that are no project's Huddle, and every direct-message channel", () => {
    expect(listedGroups(groups, shown()).map((one) => one.id)).toEqual(["g2", "dm"]);
    expect(listedGroups(groups, shown({ projects: [] })).map((one) => one.id)).toEqual(["g1", "g2", "dm"]);
  });

  it("are all of them until the projects are known, and for someone who may not read them: none is ever left unlisted", () => {
    for (const over of [{ loaded: false }, { refused: true }, { error: "the server is busy" }]) expect(listedGroups(groups, shown(over)).map((one) => one.id)).toEqual(["g1", "g2", "dm"]);
  });
});
