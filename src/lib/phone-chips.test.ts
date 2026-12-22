import { describe, expect, it } from "vitest";

import { activeChip, chipKeeps, deptChip, flatForPhone, phoneChips } from "./phone-chips";

const bot = (id: string, extra: { section?: string; unread?: boolean; hidden?: boolean; tasks?: Array<{ unread?: boolean }> } = {}) => ({ id, unread: false, ...extra }) as { id: string; unread: boolean; section?: string; hidden?: boolean; tasks?: never };

describe("the phone's filter chips", () => {
  const bots = [bot("scout", { section: "Operations", unread: true }), bot("ledger", { section: "Operations" }), bot("nova", { section: "Growth", tasks: [{ unread: true }] }), bot("atlas"), bot("ghost", { section: "Hidden team", hidden: true, unread: true })];

  it("are All, Unread with how many, then each department that has a bot, in the person's own order", () => {
    expect(phoneChips(bots, ["Growth", "Empty", "Operations"])).toEqual([
      { id: "all", label: "All" }, { id: "unread", label: "Unread", count: 2 }, { id: "dept:Growth", label: "Growth" }, { id: "dept:Operations", label: "Operations" },
    ]);
  });

  it("list a department nobody ordered after the ordered ones, and never a hidden bot's", () => {
    expect(phoneChips(bots, ["Operations"]).map((chip) => chip.id)).toEqual(["all", "unread", "dept:Operations", "dept:Growth"]);
    expect(phoneChips(bots).map((chip) => chip.label)).not.toContain("Hidden team");
  });

  it("leave Unread out when nothing is unread, and draw nothing when there is nothing to choose between", () => {
    expect(phoneChips([bot("a", { section: "Work" }), bot("b")], ["Work"]).map((chip) => chip.id)).toEqual(["all", "dept:Work"]);
    expect(phoneChips([bot("a"), bot("b")])).toEqual([]);
    expect(phoneChips([])).toEqual([]);
  });

  it("keep the bots of the chip chosen", () => {
    const kept = (chip: string) => bots.filter((one) => chipKeeps(chip, one)).map((one) => one.id);
    expect(kept("all")).toEqual(["scout", "ledger", "nova", "atlas", "ghost"]);
    expect(kept("unread")).toEqual(["scout", "nova", "ghost"]);
    expect(kept(deptChip("Operations"))).toEqual(["scout", "ledger"]);
    expect(kept("something else")).toEqual([]);
  });

  it("fall back to All when the chip chosen is no longer offered", () => {
    const chips = phoneChips(bots, ["Operations"]);
    expect(activeChip(deptChip("Operations"), chips)).toBe("dept:Operations");
    expect(activeChip(deptChip("Gone"), chips)).toBe("all");
    expect(activeChip("unread", phoneChips([bot("a", { section: "Work" })]))).toBe("all");
  });

  it("list a bot flat: in no department, and untouched when it was in none", () => {
    const plain = bot("atlas");
    expect(flatForPhone(plain)).toBe(plain);
    const flat = flatForPhone(bots[0]!);
    expect(flat).toMatchObject({ id: "scout", section: undefined, unread: true });
    expect(bots[0]).toMatchObject({ section: "Operations" });
    expect(flatForPhone(bots[0]!), "the same bot is the same row each time, so the list is not drawn again for nothing").toBe(flat);
  });
});
