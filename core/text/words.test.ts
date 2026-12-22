// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { pairs, runs, unspaced } from "./words.ts";

describe("the runs of a text", () => {
  it("are its letters and digits, lower-cased, whatever stands between them", () => {
    expect(runs("Rehana's invoice #2031, due 9:40!")).toEqual(["rehana", "s", "invoice", "2031", "due", "9", "40"]);
    expect(runs("Ünïcödé naïve Привет")).toEqual(["ünïcödé", "naïve", "привет"]);
    expect(runs("")).toEqual([]);
  });

  it("keep a script without spaces apart from one with them", () => {
    expect(runs("我的会计师是Rehana Qureshi，电话555")).toEqual(["我的会计师是", "rehana", "qureshi", "电话", "555"]);
    expect(runs("東京タワーへ行く")).toEqual(["東京タワーへ行く"]);
    expect(runs("นักบัญชี ของฉัน")).toEqual(["นักบัญชี", "ของฉัน"]);
  });

  it("know which script they are in", () => {
    for (const run of ["会计", "かいけい", "タワー", "นักบัญชี", "ລາວ", "ខ្មែរ", "မြန်မာ"]) expect(unspaced(run), run).toBe(true);
    for (const run of ["invoice", "привет", "한국어", "عربي", "2031", ""]) expect(unspaced(run), run).toBe(false);
  });
});

describe("the pairs that stand for the words of a run without spaces", () => {
  it("are each two neighbouring characters, without the ones that are grammar alone", () => {
    expect(pairs("我的会计师是王芳")).toEqual(["会计", "计师", "王芳"]);
    expect(pairs("会計士は佐藤さんです")).toEqual(["会計", "計士", "士は", "は佐", "佐藤", "藤さ"]);
    expect(pairs("タワー")).toEqual(["タワ", "ワー"]);
  });

  it("are none for a single character, and count a character outside the first plane as one", () => {
    expect(pairs("王")).toEqual([]);
    expect(pairs("𠮷野家")).toEqual(["𠮷野", "野家"]);
  });
});
