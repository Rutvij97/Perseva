import { describe, expect, it } from "vitest";

import { adoptEarlierSettings } from "../electron/earlier-settings.mjs";

const earlier = (codes: number[], rest: string) => `${String.fromCharCode(...codes)}_${rest}`;

describe("adoptEarlierSettings", () => {
  it("moves a setting given under either earlier prefix to its name now, and leaves no second name behind", () => {
    const env: Record<string, string | undefined> = { [earlier([79, 77, 66], "DATA_DIR")]: "/srv/data", [earlier([79, 71, 66], "BOX_ID")]: "b1", HOME: "/home/a" };
    expect(adoptEarlierSettings(env)).toEqual(["PSV_DATA_DIR", "PSV_BOX_ID"]);
    expect(env).toEqual({ PSV_DATA_DIR: "/srv/data", PSV_BOX_ID: "b1", HOME: "/home/a" });
  });

  it("keeps the value given under the name now, and takes the first earlier prefix when both carry it", () => {
    const env: Record<string, string | undefined> = { PSV_PORT: "9000", [earlier([79, 77, 66], "PORT")]: "8799", [earlier([79, 77, 66], "LABEL")]: "one", [earlier([79, 71, 66], "LABEL")]: "two" };
    expect(adoptEarlierSettings(env)).toEqual(["PSV_LABEL"]);
    expect(env).toEqual({ PSV_PORT: "9000", PSV_LABEL: "one" });
  });

  it("leaves a name that only starts the same way", () => {
    const env: Record<string, string | undefined> = { [`${String.fromCharCode(79, 77, 66)}UDSMAN`]: "x", [`${String.fromCharCode(79, 77, 66)}_`]: "y" };
    expect(adoptEarlierSettings(env)).toEqual([]);
    expect(Object.keys(env)).toHaveLength(2);
  });
});
