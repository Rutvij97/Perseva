// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { MIN_SCORE, PASSAGE_MAX_CHARS, passages, rank, recallPart, signals, terms, type MemorySource } from "./recall.ts";

const DAY = 24 * 60 * 60_000;
const SOURCES: MemorySource[] = [
  { id: "memory/people-anika.md", title: "Anika Rao", text: "# Anika Rao\nAnika is the finance lead at Northwind.\n\n- She approves invoices over 5,000 euros.\n- Prefers a short summary by email, never a call.\n", updatedAt: 0 },
  { id: "memory/northwind.md", title: "Northwind", text: "# Northwind\nNorthwind is our largest client.\n\n## Billing\nInvoices go out on the first working day. The billing contact is Anika Rao.\n\n## Deploys\nDeploys happen on Tuesday from the release branch.\n", updatedAt: 0 },
  { id: "memory/recipes.md", title: "Recipes", text: "# Recipes\n- Dal: red lentils, turmeric, cumin.\n- Bread: flour, water, salt, yeast.\n", updatedAt: 0 },
];
const ALL = passages(SOURCES);

describe("terms", () => {
  it("keeps words that carry meaning, in any script, and drops the commonest", () => {
    expect(terms("Please send the invoice to Anika, and the Zürich résumé too")).toEqual(["send", "invoice", "anika", "zürich", "résumé", "too"]);
    expect(terms("yes do it")).toEqual(["yes"]);
  });

  it("takes pairs of neighbouring characters for the words of a script written without spaces", () => {
    expect(terms("請把發票寄給安妮卡")).toEqual(["請把", "把發", "發票", "票寄", "寄給", "給安", "安妮", "妮卡"]);
    expect(terms("我的会计师是王芳")).toEqual(["会计", "计师", "王芳"]);
    expect(terms("Invoice 給 Anika 的發票")).toEqual(["invoice", "anika", "發票"]);
  });

  it("reads a text in a script with spaces exactly as before", () => {
    const before = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) => !["the", "and", "for", "you", "with", "this", "please", "now"].includes(word));
    for (const text of ["Rehana's invoice #2031 is due 9:40, ok?", "Привет, как дела с отчётом", "한국어 문장 하나", "مرحبا بالعالم", "naïve café déjà-vu x1 ab", "𝒜𝒷 𝒜𝒷𝒸", "", "a b c"]) {
      expect(terms(text).filter((word) => !["the", "and", "for", "you", "with", "this", "please", "now"].includes(word)), text).toEqual(before(text).filter((word) => terms(word).length > 0));
    }
  });
});

describe("recall in a script written without spaces", () => {
  const rows = (texts: string[]): MemorySource[] => texts.map((text, i) => ({ id: `memory/n${i}.md`, title: `n${i}`, text, updatedAt: 0 }));
  const top = (sources: MemorySource[], message: string) => rank(passages(sources), { message }, 10 * DAY)[0]?.text;

  it("finds in Chinese what was written of a thing, asked in other words around it", () => {
    const sources = rows(["我的会计师是王芳，她在上海工作。", "站会每个工作日九点四十分开始。", "午餐不能有腰果，我过敏。", "打印机在三楼走廊尽头。"]);
    expect(top(sources, "谁是我的会计师？")).toContain("王芳");
    expect(top(sources, "站会几点开始")).toContain("九点四十");
    expect(top(sources, "腰果可以吃吗")).toContain("过敏");
    expect(rank(passages(sources), { message: "明天天气怎么样" }, 10 * DAY)).toEqual([]);
  });

  it("finds in Japanese across kanji, katakana and the grammar between them", () => {
    const sources = rows(["会計士は佐藤さんです。大阪の事務所にいます。", "朝会は平日の九時四十分からです。", "昼食にカシューナッツは絶対に入れないでください。", "プリンターは三階の廊下の奥にあります。"]);
    expect(top(sources, "私の会計士は誰ですか")).toContain("佐藤");
    expect(top(sources, "カシューナッツは食べられますか")).toContain("昼食");
    expect(top(sources, "プリンターはどこ")).toContain("三階");
  });

  it("finds in Thai, whose vowels are marks and not letters", () => {
    const sources = rows(["นักบัญชีของฉันคือคุณกิตติ ทำงานที่เชียงใหม่", "ประชุมเช้าเริ่มเก้าโมงสี่สิบทุกวันทำงาน", "อาหารกลางวันห้ามมีเม็ดมะม่วงหิมพานต์", "เครื่องพิมพ์อยู่ชั้นสามสุดทางเดิน"]);
    expect(top(sources, "นักบัญชีของฉันคือใคร")).toContain("กิตติ");
    expect(top(sources, "เครื่องพิมพ์อยู่ที่ไหน")).toContain("ชั้นสาม");
  });

  it("does not recall on grammar alone", () => {
    const sources = rows(["这是我们的打印机。", "那是他们的会议室。", "会計士は佐藤さんです。", "それはペンです。"]);
    expect(rank(passages(sources), { message: "这是你的吗" }, 10 * DAY)).toEqual([]);
    expect(rank(passages(sources), { message: "あれはなんですか" }, 10 * DAY)).toEqual([]);
  });
});

describe("passages", () => {
  it("splits at headings, blank lines and list items, and each keeps the heading it sits under", () => {
    const texts = ALL.filter((passage) => passage.source === "memory/northwind.md").map((passage) => passage.text);
    expect(texts).toEqual([
      "Northwind is our largest client.",
      "Billing: Invoices go out on the first working day. The billing contact is Anika Rao.",
      "Deploys happen on Tuesday from the release branch.",
    ]);
    expect(ALL.find((passage) => passage.text.includes("approves invoices"))!.text).toBe("Anika Rao: She approves invoices over 5,000 euros.");
  });

  it("gives a passage the same id while its text is unchanged, and a new one when it changes", () => {
    const again = passages(SOURCES);
    expect(again.map((passage) => passage.id)).toEqual(ALL.map((passage) => passage.id));
    const edited = passages([{ ...SOURCES[2]!, text: "# Recipes\n- Dal: red lentils, turmeric, cumin, ginger.\n" }]);
    expect(ALL.map((passage) => passage.id)).not.toContain(edited[0]!.id);
    expect(new Set(ALL.map((passage) => passage.id)).size).toBe(ALL.length);
  });

  it("cuts a long block into pieces short enough to send whole, and skips what has no words", () => {
    const long = passages([{ id: "m/long.md", title: "Long", text: `# Long\n${"invoice ".repeat(300)}\n\n---\n` }]);
    expect(long.length).toBeGreaterThan(3);
    expect(long.every((passage) => passage.text.length <= PASSAGE_MAX_CHARS)).toBe(true);
  });
});

describe("rank", () => {
  it("puts the passages that share the message's rarer words first, and leaves out what shares nothing", () => {
    const ranked = rank(ALL, { message: "Who approves the Northwind invoices?" }, 100 * DAY);
    expect(ranked[0]!.text).toBe("Anika Rao: She approves invoices over 5,000 euros.");
    expect(ranked.map((passage) => passage.text).join("\n")).toContain("Invoices go out on the first working day");
    expect(ranked.some((passage) => passage.source === "memory/recipes.md")).toBe(false);
    expect(ranked.every((passage) => passage.score >= MIN_SCORE)).toBe(true);
  });

  it("finds a note by its date, whichever way the note and the question write it", () => {
    const log: MemorySource = { id: "log.md", title: "log", text: ["- 2030-07-01: Review of the plan; nothing decided.", "- 2030-07-03: Decided to drop the print catalogue.", "- 2030-07-08: Decided to keep the Friday meeting.", "- 2030-08-03: Decided on the new supplier."].join("\n") };
    for (const asked of ["What did we decide on 3 July 2030?", "What did we decide on July 3rd, 2030?", "Was haben wir am 3. Juli 2030 entschieden?"]) {
      expect(rank(passages([log]), { message: asked }, 0)[0]!.text, asked).toContain("print catalogue");
    }
    const spoken: MemorySource = { id: "notes.md", title: "notes", text: "- On 3 July 2030 we chose the heron logo.\n- On 4 July 2030 we chose the paper." };
    expect(rank(passages([spoken]), { message: "what happened on 2030-07-03" }, 0)[0]!.text).toContain("heron logo");
  });

  it("finds every note of a file by the other names its subject goes by", () => {
    const dining: MemorySource = { id: "memory/dining.md", title: "Dining", text: "- Loves pasta, hates olives\n- Friday is fish day", also: ["food", "restaurants", "lunch"] };
    const ranked = rank(passages([dining, ...SOURCES]), { message: "Can you suggest some restaurants for Friday?" }, 0);
    expect(ranked.map((passage) => passage.text).slice(0, 2)).toEqual(["Friday is fish day", "Loves pasta, hates olives"]);
    expect(rank(passages([{ ...dining, also: [] }]), { message: "Any restaurants nearby?" }, 0)).toEqual([]);
  });

  it("finds the only note there is by one word of it, and not a word that many notes share", () => {
    const one: MemorySource = { id: "memory/dining.md", title: "dining", text: "- Loves pasta, hates olives" };
    expect(rank(passages([one]), { message: "Shall I order the pasta?" }, 0).map((passage) => passage.text)).toEqual(["Loves pasta, hates olives"]);
    const many: MemorySource = { id: "memory/log.md", title: "log", text: Array.from({ length: 12 }, (_unused, n) => `- Meeting ${n + 1} went well.`).join("\n") };
    expect(rank(passages([many]), { message: "How was the meeting?" }, 0)).toEqual([]);
  });

  it("relates through a name: a question about the billing contact brings what is known of her", () => {
    const ranked = rank(ALL, { message: "How should I reach Anika about billing?" }, 100 * DAY);
    const texts = ranked.map((passage) => passage.text);
    expect(texts.some((text) => text.includes("Prefers a short summary by email"))).toBe(true);
    expect(texts.some((text) => text.includes("The billing contact is Anika Rao"))).toBe(true);
  });

  it("a terse message borrows the goal's and the notes' words in full", () => {
    expect(rank(ALL, { message: "yes, do it" }, 100 * DAY)).toEqual([]);
    const withGoal = rank(ALL, { message: "yes, do it", goal: "Send the Northwind invoices for March" }, 100 * DAY);
    expect(withGoal[0]!.source).toBe("memory/northwind.md");
    const withNotes = rank(ALL, { message: "ok", notes: ["Deploys wait for the release branch"] }, 100 * DAY);
    expect(withNotes[0]!.text).toContain("Deploys happen on Tuesday");
  });

  it("a wordy message leads, and the goal only adds to it", () => {
    const ranked = rank(ALL, { message: "What goes into the dal recipe with lentils?", goal: "Send the Northwind invoices" }, 100 * DAY);
    expect(ranked[0]!.source).toBe("memory/recipes.md");
  });

  it("prefers what was written lately when two passages match alike", () => {
    const twins: MemorySource[] = [
      { id: "m/old.md", title: "Old", text: "The office wifi password rotates monthly.", updatedAt: 0 },
      { id: "m/new.md", title: "New", text: "The office wifi password rotates monthly.", updatedAt: 99 * DAY },
    ];
    expect(rank(passages(twins), { message: "office wifi password" }, 100 * DAY).map((passage) => passage.source)).toEqual(["m/new.md", "m/old.md"]);
  });

  it("returns nothing for an empty query or an empty memory", () => {
    expect(rank(ALL, { message: "" }, 0)).toEqual([]);
    expect(rank([], { message: "invoices" }, 0)).toEqual([]);
  });
});

describe("signals and the part", () => {
  it("says how strongly memory spoke: nothing, something, a lot", () => {
    expect(signals([])).toBe(0);
    expect(signals(rank(ALL, { message: "dal lentils" }, 100 * DAY))).toBe(1);
    expect(signals(rank(ALL, { message: "Anika Rao Northwind billing invoices approves" }, 100 * DAY))).toBe(2);
  });

  it("writes each recalled passage with the file it came from", () => {
    const ranked = rank(ALL, { message: "dal lentils" }, 100 * DAY);
    expect(recallPart(ranked.slice(0, 1))).toBe("- [Recipes] Recipes: Dal: red lentils, turmeric, cumin.");
    expect(recallPart([])).toBe("");
  });
});
