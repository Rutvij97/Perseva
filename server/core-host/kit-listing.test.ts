// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { alwaysListed, HARNESS_TOOL_NAMES, KIT_APP_TOOLS } from "../../core/tools/kit.ts";
import { availableTools } from "../drivers/agents-catalog.ts";
import type { CatalogProfile } from "../drivers/agents-catalog-profile.ts";

const profile = (extra: Partial<CatalogProfile> = {}): CatalogProfile => ({ skillAuthoring: true, sharedComputers: false, voiceNotes: false, chief: false, leavesCommands: true, botId: "b1", ...extra });
const deferred = (tool: unknown) => (tool as { _meta?: Record<string, unknown> })._meta?.["anthropic/alwaysLoad"] === false;

describe("which of the app's tools a bot is shown in full", () => {
  it("shows the harness's own tools and the kit in full, and marks every other tool to be fetched when reached for", () => {
    const tools = availableTools(profile());
    const full = tools.filter((tool) => !deferred(tool)).map((tool) => tool.name).sort();
    expect(full).toEqual([...HARNESS_TOOL_NAMES, ...KIT_APP_TOOLS].sort());
    const later = tools.filter(deferred).map((tool) => tool.name);
    for (const name of ["coordinate_bots", "trigger", "wait_until", "memory_log", "show_widget", "start_thread", "list_bots"]) expect(later).toContain(name);
    expect(full).toContain("memory_update");
    expect(later.length).toBeGreaterThan(30);
  });

  it("keeps the kit small: what is always shown costs a fraction of the whole list", () => {
    const tools = availableTools(profile());
    const size = (list: typeof tools) => JSON.stringify(list.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))).length;
    const shown = size(tools.filter((tool) => !deferred(tool)));
    expect(shown).toBeLessThan(16_000);
    expect(shown).toBeLessThan(size(tools) / 4);
  });

  it("knows its kit by name", () => {
    expect(alwaysListed("goal_open")).toBe(true);
    expect(alwaysListed("note")).toBe(true);
    expect(alwaysListed("tool_result_read")).toBe(true);
    expect(alwaysListed("session_search")).toBe(true);
    expect(alwaysListed("coordinate_bots")).toBe(false);
    expect(alwaysListed("anything_else")).toBe(false);
  });
});
