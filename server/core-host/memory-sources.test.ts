// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { createMemorySources, RECALL_MAX_BYTES, RECALL_MAX_FILES } from "./memory-sources.ts";

function store(files: Record<string, { text: string; modifiedAt: number; bytes?: number }>, clock = { day: "2026-11-30" }) {
  const reads: string[] = [];
  const sources = createMemorySources({
    today: () => clock.day,
    overview: ((botId: string) => {
      if (botId === "broken") throw new Error("no workspace");
      return { topics: Object.entries(files).map(([path, file]) => ({ path, name: path.split("/").at(-1)!, bytes: file.bytes ?? file.text.length, modifiedAt: file.modifiedAt })) };
    }) as never,
    doc: ((_botId: string, path: string) => {
      reads.push(path);
      const file = files[path];
      return { path, text: file?.text ?? "", hash: "", exists: Boolean(file) };
    }) as never,
  });
  return { sources, reads, files };
}

describe("a bot's memory files as recall sources", () => {
  it("takes each topic file with its heading as its title, or its file name when it has none", () => {
    const { sources } = store({
      "memory/people-anika.md": { text: "# Anika Rao\nFinance lead.", modifiedAt: 5 },
      "memory/deploy_notes.md": { text: "Deploys happen on Tuesday.", modifiedAt: 3 },
    });
    expect(sources("b1")).toEqual([
      { id: "memory/people-anika.md", title: "Anika Rao", text: "# Anika Rao\nFinance lead.", updatedAt: 5 },
      { id: "memory/deploy_notes.md", title: "deploy notes", text: "Deploys happen on Tuesday.", updatedAt: 3 },
    ]);
  });

  it("reads a file's frontmatter as what it is called, never as a note in it", () => {
    const { sources } = store({
      "memory/dining.md": { text: "---\ntitle: Dining\ndescription: Where and what they like to eat\naliases: [food, restaurants, lunch]\n---\n- Loves pasta, hates olives\n", modifiedAt: 5 },
      "memory/rule.md": { text: "# Rules\n\nBefore\n\n---\n\nAfter\n", modifiedAt: 4 },
    });
    expect(sources("b1")).toEqual([
      { id: "memory/dining.md", title: "Dining", text: "- Loves pasta, hates olives\n", also: ["food", "restaurants", "lunch", "Where and what they like to eat"], updatedAt: 5 },
      // A line of dashes inside a file is a rule, not frontmatter.
      { id: "memory/rule.md", title: "Rules", text: "# Rules\n\nBefore\n\n---\n\nAfter\n", updatedAt: 4 },
    ]);
  });

  it("reads a file again only when it changed", () => {
    const { sources, reads, files } = store({ "memory/a.md": { text: "# A\none", modifiedAt: 1 } });
    sources("b1");
    sources("b1");
    expect(reads).toEqual(["memory/a.md"]);
    files["memory/a.md"] = { text: "# A\ntwo and more", modifiedAt: 2 };
    expect(sources("b1")[0]!.text).toBe("# A\ntwo and more");
    expect(reads).toHaveLength(2);
  });

  it("has nothing for a bot with no readable memory, skips a file that vanished, and reads at most the newest files", () => {
    const { sources } = store({});
    expect(sources("broken")).toEqual([]);
    const gone = store({ "memory/a.md": { text: "x", modifiedAt: 1 } });
    delete gone.files["memory/a.md"];
    gone.files["memory/b.md"] = { text: "# B\nstill here", modifiedAt: 2 };
    expect(gone.sources("b1").map((source) => source.id)).toEqual(["memory/b.md"]);
    const many = store(Object.fromEntries(Array.from({ length: RECALL_MAX_FILES + 20 }, (_, i) => [`memory/t${i}.md`, { text: `# T${i}\nfact ${i}`, modifiedAt: i }])));
    expect(many.sources("b1")).toHaveLength(RECALL_MAX_FILES);
  });

  it("leaves out a note whose day has passed, a note a later one replaced, and the archive, and reads a file again when the day turns", () => {
    const clock = { day: "2026-11-30" };
    const { sources, reads } = store({
      "memory/travel.md": { text: "# Travel\n- 2026-11-01 · Flies to Pune on Friday · until 2026-11-30\n- 2026-10-02 · ~~Office is in Pune~~ · superseded 2026-11-03\n- 2026-11-03 · Office is in Mumbai\n", modifiedAt: 5 },
      "memory/archive.md": { text: "# Archive\n- 2026-01-01 · The old address was 12 Hill Road\n", modifiedAt: 9 },
    }, clock);
    expect(sources("b1")).toEqual([{ id: "memory/travel.md", title: "Travel", text: "# Travel\n- 2026-11-01 · Flies to Pune on Friday · until 2026-11-30\n- 2026-11-03 · Office is in Mumbai\n", updatedAt: 5 }]);
    clock.day = "2026-12-01";
    expect(sources("b1")[0]!.text).toBe("# Travel\n- 2026-11-03 · Office is in Mumbai\n");
    expect(reads).toEqual(["memory/travel.md", "memory/travel.md"]);
  });

  it("holds no file that is gone, nothing of a bot that is gone, and no more text than its limit", () => {
    const { sources, files } = store({ "memory/a.md": { text: "# A\none", modifiedAt: 2 }, "memory/b.md": { text: "# B\ntwo", modifiedAt: 1 } });
    sources("b1");
    sources("b2");
    expect(sources.held()).toBe(4);
    delete files["memory/b.md"];
    sources("b1");
    expect(sources.held()).toBe(3);
    sources.forget("b2");
    expect(sources.held()).toBe(1);
    const big = store({ "memory/new.md": { text: "# New\nfact", modifiedAt: 3, bytes: RECALL_MAX_BYTES - 10 }, "memory/old.md": { text: "# Old\nfact", modifiedAt: 1, bytes: 100 } });
    expect(big.sources("b1").map((source) => source.id)).toEqual(["memory/new.md"]);
    // One file too large to hold at all does not stop the smaller, older ones from being recalled.
    const huge = store({ "memory/report.md": { text: "# Report\nx", modifiedAt: 3, bytes: RECALL_MAX_BYTES + 1 }, "memory/old.md": { text: "# Old\nfact", modifiedAt: 1, bytes: 100 } });
    expect(huge.sources("b1").map((source) => source.id)).toEqual(["memory/old.md"]);
  });
});
