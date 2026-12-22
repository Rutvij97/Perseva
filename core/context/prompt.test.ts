// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { compose, forgetDelivered, kitChars, newMemoryItems, nothingDelivered, type MemoryItem, type PromptPart } from "./prompt.ts";
import { REPEAT_MIN_CHARS, withoutRepeats } from "./prompt.ts";

const part = (id: string, text: string, extra: Partial<PromptPart> = {}): PromptPart => ({ id, label: id[0]!.toUpperCase() + id.slice(1), text, ...extra });

describe("compose", () => {
  it("renders each part as a labelled section, in order, separated by a blank line", () => {
    const result = compose({ stable: [part("identity", "You are Ada."), part("soul", "Brief and direct.")], volatile: [part("goal", "Objective: ship it")] });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.stable).toBe("# Identity\nYou are Ada.\n\n# Soul\nBrief and direct.");
    expect(result.volatile).toBe("# Goal\nObjective: ship it");
  });

  it("gives the same bytes for the same input, every time", () => {
    const input = { stable: [part("identity", "You are Ada."), part("how", "Act now.")], volatile: [] };
    const a = compose(input);
    const b = compose(JSON.parse(JSON.stringify(input)) as typeof input);
    expect(a).toEqual(b);
  });

  it("skips empty parts without leaving a heading behind", () => {
    const result = compose({ stable: [part("identity", "You are Ada."), part("soul", "   ")], volatile: [] });
    expect(result.ok && result.stable).toBe("# Identity\nYou are Ada.");
    expect(result.ok && result.receipt.stable.map((r) => r.id)).toEqual(["identity"]);
  });

  it("fails on a repeated id, in either half", () => {
    expect(compose({ stable: [part("a", "x"), part("a", "y")], volatile: [] })).toEqual({ ok: false, problems: [{ kind: "duplicate-id", id: "a" }] });
    expect(compose({ stable: [part("a", "x")], volatile: [part("a", "y")] })).toMatchObject({ ok: false, problems: [{ kind: "duplicate-id", id: "a" }] });
  });

  it("fails a part over its budget instead of cutting it", () => {
    const result = compose({ stable: [part("how", "x".repeat(100), { budget: 50 })], volatile: [] });
    expect(result).toEqual({ ok: false, problems: [{ kind: "over-budget", id: "how", chars: 106, budget: 50 }] });
  });

  it("fails when the stable half exceeds its total budget", () => {
    const result = compose({ stable: [part("a", "x".repeat(60)), part("b", "y".repeat(60))], volatile: [], stableBudget: 100 });
    expect(result).toMatchObject({ ok: false, problems: [{ kind: "stable-over-budget", budget: 100 }] });
  });

  it("reports every problem at once", () => {
    const result = compose({ stable: [part("a", "x".repeat(60), { budget: 10 }), part("a", "y"), { id: "n", label: " ", text: "t" }], volatile: [] });
    expect(!result.ok && result.problems.map((p) => p.kind)).toEqual(["over-budget", "duplicate-id", "empty-label"]);
  });

  it("the receipt accounts for every character", () => {
    const result = compose({ stable: [part("a", "one"), part("b", "two")], volatile: [part("c", "three")] });
    if (!result.ok) throw new Error("expected ok");
    const sum = result.receipt.stable.reduce((total, r) => total + r.chars, 0) + 2 * (result.receipt.stable.length - 1);
    expect(sum).toBe(result.stable.length);
  });
});

describe("memory items are not re-sent", () => {
  const items = (n: number, size = 100): MemoryItem[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, text: "x".repeat(size) }));

  it("sends the best items within the budget and records them", () => {
    const { items: sent, delivered, cut } = newMemoryItems(items(5), nothingDelivered(), 250);
    expect(sent.map((i) => i.id)).toEqual(["m0", "m1"]);
    expect(cut).toBe(3);
    expect(delivered.memoryItems).toEqual(["m0", "m1"]);
  });

  it("an item loaded once is not sent again in later turns", () => {
    let delivered = nothingDelivered();
    ({ delivered } = newMemoryItems(items(2), delivered, 1_000));
    for (let turn = 4; turn <= 10; turn++) {
      const next = newMemoryItems(items(3), delivered, 1_000);
      expect(next.items.map((i) => i.id)).toEqual(turn === 4 ? ["m2"] : []);
      delivered = next.delivered;
    }
  });

  it("skips an item that does not fit and still takes a smaller one behind it", () => {
    const ranked: MemoryItem[] = [{ id: "big", text: "x".repeat(900) }, { id: "small", text: "y".repeat(50) }];
    const { items: sent, cut } = newMemoryItems(ranked, nothingDelivered(), 100);
    expect(sent.map((i) => i.id)).toEqual(["small"]);
    expect(cut).toBe(1);
  });

  it("after a compression everything may be sent again; after a tidy, only what the tidy removed", () => {
    const { delivered } = newMemoryItems(items(3), nothingDelivered(), 1_000);
    expect(forgetDelivered(delivered, "all").memoryItems).toEqual([]);
    const afterTidy = forgetDelivered(delivered, ["m1"]);
    expect(newMemoryItems(items(3), afterTidy, 1_000).items.map((i) => i.id)).toEqual(["m1"]);
  });
});

describe("kitChars", () => {
  it("measures tool definitions as they are sent", () => {
    const tools = [{ name: "ask_user", description: "Ask the person and wait.", inputSchema: { type: "object", properties: { question: { type: "string" } }, required: ["question"] } }];
    expect(kitChars(tools)).toBe(JSON.stringify(tools[0]).length);
    expect(kitChars([])).toBe(0);
  });
});

describe("saying no rule twice", () => {
  const rule = "Never claim success before an applied result, and report failures honestly.";
  const other = "Follow the tool result: a change you ask for applies immediately and the person sees it with an Undo.";

  it("keeps a sentence where it is first said and leaves it out of every later part, exactly as written otherwise", () => {
    const parts = [
      { id: "a", label: "A", text: ` Do this first. ${rule} Then carry on.` },
      { id: "b", label: "B", text: `Something of B's own.\n- ${other}\n- ${rule}\nAnd a closing line of B.` },
      { id: "c", label: "C", text: `${other} ${rule}` },
    ];
    const out = withoutRepeats(parts);
    expect(out[0]).toBe(parts[0]);
    expect(out[1]!.text).toBe(`Something of B's own.\n- ${other}\nAnd a closing line of B.`);
    expect(out[2]!.text).toBe("");
    expect(out.map((part) => part.id)).toEqual(["a", "b", "c"]);
  });

  it("leaves short sentences alone however often they are said, and ones that differ by a word", () => {
    const parts = [
      { id: "a", label: "A", text: "Do not guess. Be brief." },
      { id: "b", label: "B", text: `Do not guess. Be brief. ${rule}` },
      { id: "c", label: "C", text: rule.replace("honestly", "plainly") },
    ];
    expect(withoutRepeats(parts).map((part) => part.text)).toEqual(parts.map((part) => part.text));
    expect("Do not guess.".length).toBeLessThan(REPEAT_MIN_CHARS);
  });

  it("treats the same sentence with different spacing as the same, and gives the same result every time", () => {
    const parts = [{ id: "a", label: "A", text: rule }, { id: "b", label: "B", text: `Before.  ${rule.replace("result, and", "result,  and")}\nAfter.` }];
    expect(withoutRepeats(parts)[1]!.text).toBe("Before.  After.");
    expect(withoutRepeats(parts)).toEqual(withoutRepeats(parts));
  });

  it("carries what was said from one list of parts to the next", () => {
    const said = new Set<string>();
    withoutRepeats([{ id: "a", label: "A", text: rule }], said);
    expect(withoutRepeats([{ id: "v", label: "V", text: `${rule} New this turn.` }], said)[0]!.text).toBe("New this turn.");
  });
});

