import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { removeOldToolSpills } from "./old-tool-spills.ts";

it("removes the result copies older versions left, and keeps what an added tool server stored beside them", async () => {
  const root = mkdtempSync(join(tmpdir(), "spills-"));
  mkdirSync(join(root, "chat-1"));
  writeFileSync(join(root, "chat-1", `${"a1".repeat(32)}.txt`), "old copy");
  writeFileSync(join(root, "chat-1", "1798000000000-41-0-search.json"), "kept result");
  await removeOldToolSpills(root);
  expect(readdirSync(join(root, "chat-1"))).toEqual(["1798000000000-41-0-search.json"]);
  await expect(removeOldToolSpills(join(root, "missing"))).resolves.toBeUndefined();
});
