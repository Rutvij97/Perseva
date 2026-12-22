// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { ENGINE_CODING_TOOLS, ENGINE_OWN_SCHEDULING, ENGINE_SKILLS_PAST_THE_SWITCH, engineSurfaceOff } from "./surface.ts";

const SCHEDULING = ["CronCreate", "CronDelete", "CronList", "Monitor", "RemoteTrigger", "PushNotification", "SendMessage"];

describe("what a bot's turn leaves out of the engine's own surface", () => {
  it("leaves out the engine's scheduling and messaging tools for every bot", () => {
    for (const worksInFolder of [true, false]) for (const tool of SCHEDULING) expect(engineSurfaceOff({ worksInFolder }).tools).toContain(tool);
  });

  it("leaves out the engine's skills and its tools for a code folder, except for a bot that works in a folder", () => {
    const answering = engineSurfaceOff({ worksInFolder: false });
    expect(answering.bundledSkills).toBe(true);
    expect(answering.skillsByName).toEqual(["design", "doctor", "plugin-authoring"]);
    expect(answering.tools).toEqual([...SCHEDULING, "EnterWorktree", "ExitWorktree", "NotebookEdit", "DesignSync"]);
    const coding = engineSurfaceOff({ worksInFolder: true });
    expect(coding).toEqual({ tools: SCHEDULING, bundledSkills: false, skillsByName: [] });
  });

  it("names nothing twice and nothing the bot needs to do its own work", () => {
    const all = [...ENGINE_OWN_SCHEDULING, ...ENGINE_CODING_TOOLS];
    expect(new Set(all).size).toBe(all.length);
    for (const needed of ["Read", "Write", "Edit", "Bash", "Grep", "Glob", "WebSearch", "WebFetch", "Skill", "Task", "TodoWrite", "ToolSearch"]) expect(all).not.toContain(needed);
    expect(new Set(ENGINE_SKILLS_PAST_THE_SWITCH).size).toBe(ENGINE_SKILLS_PAST_THE_SWITCH.length);
  });
});
