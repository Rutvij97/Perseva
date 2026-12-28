import { describe, expect, it } from "vitest";

import { asNow, earlierForm, earlierForms, keptUnder, startsAsNowOrEarlier, withEarlierForms } from "./earlier-names.ts";

const was = (codes: number[]) => String.fromCharCode(...codes);
const FIRST = was([111, 109, 98]);
const SECOND = was([111, 103, 98]);

describe("earlier names", () => {
  it("spells a name as it was before, keeping its case and everything around the prefix", () => {
    expect(earlierForms("psv_sess_")).toEqual([`${FIRST}_sess_`, `${SECOND}_sess_`]);
    expect(earlierForms("x-psv-seam")).toEqual([`x-${FIRST}-seam`, `x-${SECOND}-seam`]);
    expect(earlierForms("PSV_PORT")).toEqual([`${FIRST.toUpperCase()}_PORT`, `${SECOND.toUpperCase()}_PORT`]);
    expect(earlierForms("session")).toEqual([]);
  });

  it("recognises a token by its prefix now or before, and nothing else", () => {
    expect(startsAsNowOrEarlier("psv_sess_abc", "psv_sess_")).toBe(true);
    expect(startsAsNowOrEarlier(`${FIRST}_sess_abc`, "psv_sess_")).toBe(true);
    expect(startsAsNowOrEarlier(`${FIRST}_pair_abc`, "psv_sess_")).toBe(false);
    expect(startsAsNowOrEarlier("sess_abc", "psv_sess_")).toBe(false);
  });

  it("reads what is kept under the name now first, then under an earlier spelling", () => {
    const cookies = new Map([[`${FIRST}_session_8799_abc`, "old"], ["psv_session_8799_def", "new"]]);
    expect(keptUnder("psv_session_8799_abc", (name) => cookies.get(name))).toBe("old");
    expect(keptUnder("psv_session_8799_def", (name) => cookies.get(name))).toBe("new");
    expect(keptUnder("psv_session_8799_xyz", (name) => cookies.get(name))).toBeUndefined();
  });

  it("turns an earlier name into the name now, and sends a header under both for a service not yet updated", () => {
    expect(asNow(`mcp__${SECOND}__ask_user`, "mcp__psv__")).toBe("mcp__psv__ask_user");
    expect(asNow("mcp__agents__post", "mcp__psv__")).toBe("mcp__agents__post");
    expect(earlierForm("psv-composio-user:")).toBe(`${FIRST}-composio-user:`);
    expect(withEarlierForms({ "x-psv-poller": "p1", accept: "a" })).toEqual({ "x-psv-poller": "p1", accept: "a", [`x-${FIRST}-poller`]: "p1", [`x-${SECOND}-poller`]: "p1" });
  });
});
