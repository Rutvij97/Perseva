import { describe, expect, it } from "vitest";

import { adoptEarlierKeys } from "./earlier-storage";

const earlier = (codes: number[], rest: string) => `${String.fromCharCode(...codes)}${rest}`;

function storageOf(start: Record<string, string>) {
  const kept = new Map(Object.entries(start));
  return {
    kept,
    get length() { return kept.size; },
    key: (index: number) => [...kept.keys()][index] ?? null,
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => void kept.set(name, value),
    removeItem: (name: string) => void kept.delete(name),
  };
}

describe("adoptEarlierKeys", () => {
  it("moves each key kept under an earlier prefix to its name now, whatever joins the prefix to the rest", () => {
    const storage = storageOf({
      [earlier([111, 109, 98], "-drafts")]: "{\"t1\":\"half a message\"}", [earlier([111, 109, 98], ".session-ended")]: "1",
      [earlier([111, 103, 98], "-skin")]: "dark", other: "stays",
    });
    expect(adoptEarlierKeys(storage).sort()).toEqual(["psv-drafts", "psv-skin", "psv.session-ended"]);
    expect(Object.fromEntries(storage.kept)).toEqual({ "psv-drafts": "{\"t1\":\"half a message\"}", "psv.session-ended": "1", "psv-skin": "dark", other: "stays" });
  });

  it("keeps what is already there under the name now, and still clears the earlier key", () => {
    const storage = storageOf({ "psv-skin": "light", [earlier([111, 109, 98], "-skin")]: "dark" });
    expect(adoptEarlierKeys(storage)).toEqual([]);
    expect(Object.fromEntries(storage.kept)).toEqual({ "psv-skin": "light" });
  });

  it("leaves a key that only starts with the same letters", () => {
    const storage = storageOf({ [earlier([111, 109, 98], "re")]: "x", [earlier([111, 109, 98], "")]: "y" });
    expect(adoptEarlierKeys(storage)).toEqual([]);
    expect(storage.kept.size).toBe(2);
  });
});
