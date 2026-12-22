import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { audienceBrowserSuffix } from "../browser/audience.ts";
import { audienceHomeKey, engineHomesRoot } from "./layout.ts";

describe("an audience's engine home", () => {
  it("is keyed like the audience's browser: the team's, a group chat's or a person's, never another's", () => {
    expect(audienceHomeKey("team")).toBe("team");
    expect(audienceHomeKey("member:p_bob")).toBe(audienceBrowserSuffix("member:p_bob").slice(2));
    expect(audienceHomeKey("room:r1")).toMatch(/^room-[0-9a-f]{16}$/);
    expect(new Set(["team", "member:p_bob", "member:p_olive", "room:r1"].map((audience) => audienceHomeKey(audience as Parameters<typeof audienceHomeKey>[0]))).size).toBe(4);
  });

  it("sits in one folder of the data folder", () => {
    expect(engineHomesRoot("data")).toBe(join(resolve("data"), "engine-homes"));
  });
});
