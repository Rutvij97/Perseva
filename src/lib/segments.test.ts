import { describe, expect, it } from "vitest";

import { SEGMENTS, segment } from "./segments";

describe("the one look of a row of segments", () => {
  it("gives every segment the same padding, text and phone sizing, and marks the chosen one", () => {
    for (const chosen of [true, false]) {
      for (const part of ["px-3", "h-[26px]", "touch:h-9", "text-[13px]", "rounded-full", "max-md:flex-auto", "truncate"]) expect(segment(chosen)).toContain(part);
    }
    expect(segment(true)).toContain("bg-ink/[0.1]");
    expect(segment(false)).not.toContain("bg-ink/[0.1]");
    expect(segment(false, true).split(" ")).toContain("flex-auto");
    expect(segment(false).split(" ")).not.toContain("flex-auto");
    expect(SEGMENTS).toContain("rounded-full");
  });

  it("is the only place the four rows take their look from", async () => {
    const { readFileSync } = await import("node:fs");
    for (const file of ["src/components/inbox/InboxPanel.tsx", "src/components/ProjectsPage.tsx", "src/components/TeamMapPage.tsx", "src/components/TriggersPage.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toContain("@/lib/segments");
      expect(source, file).not.toContain('"bg-raised text-ink shadow-sm"');
    }
  });
});
