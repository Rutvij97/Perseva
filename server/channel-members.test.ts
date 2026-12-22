import { describe, expect, it } from "vitest";

import { checkedChannelMembers } from "./channel-members.ts";

const bots: Record<string, { hidden?: boolean }> = { a: {}, b: {}, gone: { hidden: true } };
const bot = (id: string) => bots[id];

describe("checkedChannelMembers", () => {
  it("takes known bots once each", () => {
    expect(checkedChannelMembers(["a", "b", "a"], bot)).toEqual({ ok: true, memberIds: ["a", "b"] });
    expect(checkedChannelMembers(["a", "gone"], bot)).toEqual({ ok: true, memberIds: ["a", "gone"] });
  });

  it("refuses what is not a list of known bots", () => {
    expect(checkedChannelMembers("a", bot)).toEqual({ ok: false, error: "memberIds must be a list of bot IDs" });
    expect(checkedChannelMembers(["a", "nobody"], bot)).toEqual({ ok: false, error: "unknown channel member: nobody" });
    expect(checkedChannelMembers(["a", 7], bot)).toEqual({ ok: false, error: "unknown channel member: 7" });
    expect(checkedChannelMembers([" "], bot)).toEqual({ ok: false, error: "unknown channel member:  " });
  });

  it("needs at least one bot, and one that is not archived", () => {
    expect(checkedChannelMembers([], bot)).toEqual({ ok: false, error: "a channel needs at least one bot" });
    expect(checkedChannelMembers(["gone"], bot)).toEqual({ ok: false, error: "a channel needs at least one active bot — every member given is archived" });
  });
});
