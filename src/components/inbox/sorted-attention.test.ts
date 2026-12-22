import { describe, expect, it, vi } from "vitest";

vi.mock("@/state/store", () => ({ useStore: () => ({ state: {}, dispatch: () => {} }) }));

const { sortedAttention } = await import("./InboxActive");

const entry = (threadId: string, task: Record<string, unknown> = {}) => ({ task: { threadId, ...task } });
const ids = (list: Array<{ task: { threadId: string } }>) => list.map((one) => one.task.threadId);

describe("which of the inbox's lists a conversation is in", () => {
  const entries = [
    entry("asks", { activity: "waiting-on-you", unread: true }), entry("busy", { busy: true }), entry("queued", { queued: true, unread: true }),
    entry("teammate", { waitingForTeammates: true }), entry("read-me", { unread: true }), entry("quiet"), entry("told", { unread: true }),
  ];
  const lists = sortedAttention(entries, new Set(["told"]));

  it("puts one that waits on the person under Needs you, whatever else is true of it", () => {
    expect(ids(lists.waiting)).toEqual(["asks"]);
  });

  it("keeps work that is going on, queued or waiting on a teammate under At work, never under Finished", () => {
    expect(ids(lists.working)).toEqual(["busy", "queued", "teammate"]);
  });

  it("lists under Finished only what has something unread that no inbox line already stands for", () => {
    expect(ids(lists.unread)).toEqual(["read-me"]);
  });
});
