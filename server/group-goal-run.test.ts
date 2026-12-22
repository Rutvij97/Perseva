import { describe, expect, it } from "vitest";
import { selectGroupGoalCoordinator } from "./group-goal-run.ts";

const members = [
  { id: "scout-id", name: "Scout" },
  { id: "chief-id", name: "Miso", chiefOfStaff: true },
  { id: "old-id", name: "Old", hidden: true },
];

describe("the lead of a goal in a room", () => {
  it("honors an explicit active lead, then an in-room Chief", () => {
    expect(selectGroupGoalCoordinator(members, { kind: "member", botId: "scout-id" })?.id).toBe("scout-id");
    expect(selectGroupGoalCoordinator(members, { kind: "everyone" })?.id).toBe("chief-id");
    expect(selectGroupGoalCoordinator(members, { kind: "member", botId: "old-id" })?.id).toBe("chief-id");
  });

  it("is nobody when the room has no active member", () => {
    expect(selectGroupGoalCoordinator([{ id: "old-id", name: "Old", hidden: true }], { kind: "everyone" })).toBeNull();
  });
});
