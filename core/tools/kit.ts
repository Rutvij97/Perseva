// Copyright (c) 2026 the Perseva authors.
import type { ToolDefinition } from "../context/prompt.ts";
import { DELEGATED_TOOLS } from "../delegation/outcome.ts";
import { JOB_TOOLS } from "../jobs/job.ts";
import { GOAL_TOOLS } from "./goal.ts";
import { NOTE_TOOL } from "./note.ts";
import { SOUL_TOOL } from "./soul.ts";
import { THING_TOOL } from "./thing.ts";

/** The harness's own tools, always listed for a bot on it. Their whole cost is counted against the kit's budget. */
export const CORE_TOOLS: readonly ToolDefinition[] = [...GOAL_TOOLS, NOTE_TOOL, THING_TOOL, SOUL_TOOL, ...JOB_TOOLS];
export const CORE_TOOL_NAMES: ReadonlySet<string> = new Set(CORE_TOOLS.map((tool) => tool.name));
/** Tools of the harness for work someone else handed over: a teammate's request, or a routine's run. They are loaded
 * for every turn all the same: a run that had to fetch the tool it reports with mostly ended on a sentence instead. */
export const HARNESS_EXTRA_TOOLS: readonly ToolDefinition[] = [...DELEGATED_TOOLS];
/** Every tool the harness itself answers. */
export const HARNESS_TOOL_NAMES: ReadonlySet<string> = new Set([...CORE_TOOLS, ...HARNESS_EXTRA_TOOLS].map((tool) => tool.name));
/** What the harness's own tools may cost in the always-listed kit, in characters. */
export const CORE_TOOLS_BUDGET = 4_340;

/**
 * Tools of the app's own that a bot is always shown in full, beside the harness's own: reading back a long result,
 * searching what was said before, and keeping what the person asks it to remember. A bot that had to fetch the last
 * one first answered "got it" and saved nothing. Every other tool of the app's is listed by name only and its
 * definition is fetched when the bot reaches for it, where the engine can do that. Measured on Claude Code, the app's
 * tools were 21,400 of the 46,100 tokens every call of a bot's turn carried.
 */
export const KIT_APP_TOOLS: readonly string[] = ["tool_result_read", "session_search", "memory_update"];

/** Whether a tool of the app's tool server is in the kit a bot on the harness is always shown in full. */
export function alwaysListed(toolName: string): boolean {
  return HARNESS_TOOL_NAMES.has(toolName) || KIT_APP_TOOLS.includes(toolName);
}
