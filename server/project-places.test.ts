import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createProjectComputers, projectBrowserSuffix, projectComputerOwner, projectSharedBrowser } from "./project-places.ts";

const a = { scope: "project-a", shared: false }, aShared = { scope: "project-a", shared: true }, b = { scope: "project-b", shared: false };

describe("a project's places", () => {
  it("leaves a bot's own browser and computer as they were outside a project", () => {
    expect(projectBrowserSuffix(null)).toBe("");
    expect(projectSharedBrowser(null)).toBeNull();
    expect(projectComputerOwner("bot-1", null)).toBe("bot-1");
  });

  it("names a bot's browser by the project, the same for every turn in it and different in another project", () => {
    expect(projectBrowserSuffix(a)).toMatch(/^--proj-[0-9a-f]{16}$/);
    expect(projectBrowserSuffix(a)).toBe(projectBrowserSuffix(aShared));
    expect(projectBrowserSuffix(a)).not.toBe(projectBrowserSuffix(b));
  });

  it("gives the project's bots one shared browser, and none to a turn in the bot's own", () => {
    expect(projectSharedBrowser(a)).toBeNull();
    expect(projectSharedBrowser(aShared)).toMatch(/^proj-[0-9a-f]{16}$/);
    expect(projectSharedBrowser(aShared)).not.toBe(projectSharedBrowser({ scope: "project-b", shared: true }));
  });

  it("gives each bot its own computer in a project, one more that the project shares, and none of them to another project", () => {
    const owners = [
      projectComputerOwner("bot-1", null), projectComputerOwner("bot-1", a), projectComputerOwner("bot-2", a),
      projectComputerOwner("bot-1", aShared), projectComputerOwner("bot-1", b), projectComputerOwner("bot-1", { scope: "project-b", shared: true }),
    ];
    expect(new Set(owners).size).toBe(owners.length);
    expect(projectComputerOwner("bot-1", aShared)).toBe(projectComputerOwner("bot-2", aShared));
  });

  it("remembers the computers it gave, across a restart, and says which are a bot's", () => {
    const file = join(mkdtempSync(join(tmpdir(), "places-")), "project-computers.json");
    const first = createProjectComputers(file);
    expect(first.owner("bot-1", null)).toBe("bot-1");
    expect(first.all()).toEqual([]);
    const own = first.owner("bot-1", a), shared = first.owner("bot-2", aShared);
    first.owner("bot-1", a);
    expect(first.all()).toEqual([{ owner: own, scope: "project-a", botId: "bot-1" }, { owner: shared, scope: "project-a" }]);

    const again = createProjectComputers(file);
    expect(again.ofBot("bot-1").map((one) => one.owner)).toEqual([own]);
    expect(again.ofBot("bot-2")).toEqual([]);
    expect(again.ofScope("project-a")).toHaveLength(2);
    again.forget([own]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual([{ owner: shared, scope: "project-a" }]);
  });

  it("starts empty from a file that cannot be read", () => {
    const file = join(mkdtempSync(join(tmpdir(), "places-")), "project-computers.json");
    writeFileSync(file, "{ not json");
    expect(createProjectComputers(file).all()).toEqual([]);
  });
});
