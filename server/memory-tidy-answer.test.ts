// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { answeredNoContradictions, parseContradictions } from "./memory-tidy.ts";

describe("a contradiction check's answer", () => {
  it("counts as an answer only when it is the object asked for", () => {
    for (const answer of ['{"pairs": []}', '```json\n{"pairs": []}\n```', ' {"pairs": []}\n']) expect(answeredNoContradictions(answer), answer).toBe(true);
    // The object and nothing else: words around it (a refusal quoting the empty answer as an example) are not that answer.
    for (const answer of ['Here it is: {"pairs": []}', 'I can\'t check these notes. A normal answer would be {"pairs": []}', '{"pairs": []} is what I would say if I could read them.']) expect(answeredNoContradictions(answer), answer).toBe(false);
    // Pairs found, or pairs that cannot be read (a null, an index given as words), are not "none".
    for (const answer of ['{"pairs": [{"a": 0, "b": 1, "keep": "b"}]}', '{"pairs": [null]}', '{"pairs": [{"a": "first", "b": "second"}]}']) expect(answeredNoContradictions(answer), answer).toBe(false);
    // A refusal, cut-off JSON or another shape finds no pairs either, but says nothing about the notes.
    for (const answer of ["", "I can't help with that.", '{"pairs": [{"a": 0,', '{"result": "none"}', "[]"]) {
      expect(answeredNoContradictions(answer), answer).toBe(false);
      expect(parseContradictions(answer, 5)).toEqual([]);
    }
  });
});

describe("what counts as a contradiction check", () => {
  it("is an answer that is the object asked for, with pairs or with none", async () => {
    const { answeredContradictions } = await import("./memory-tidy.ts");
    for (const answer of ['{"pairs": []}', '{"pairs": [{"a": 0, "b": 1, "keep": "b"}]}', '```json\n{"pairs": []}\n```']) expect(answeredContradictions(answer), answer).toBe(true);
    for (const answer of ["I can't help with that.", '{"pairs": [', "", '{"contradictions": []}', '{"pairs": [null]}', '{"pairs": [{"a": "first", "b": "second"}]}', 'For example {"pairs": []}']) expect(answeredContradictions(answer), answer).toBe(false);
  });

  it("does not take a fenced example inside a refusal for the answer", async () => {
    const { answeredContradictions, answeredNoContradictions } = await import("./memory-tidy.ts");
    const refusal = 'I can\'t review these notes. The expected answer would look like:\n```json\n{"pairs": []}\n```\nbut I have not checked them.';
    expect(answeredContradictions(refusal)).toBe(false);
    expect(answeredNoContradictions(refusal)).toBe(false);
    expect(answeredNoContradictions('```json\n{"pairs": []}\n```')).toBe(true);
  });

  it("never accepts a pair that names a line the model was not shown", () => {
    // The prompt lists the first 200 lines of a longer notebook.
    expect(parseContradictions('{"pairs": [{"a": 199, "b": 200, "keep": "a"}]}', 201)).toEqual([]);
    expect(parseContradictions('{"pairs": [{"a": 198, "b": 199, "keep": "a"}]}', 201)).toEqual([{ a: 198, b: 199, keep: "a" }]);
  });
});
