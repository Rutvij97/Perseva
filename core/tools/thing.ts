// Copyright (c) 2026 the Perseva authors.
import type { ToolDefinition } from "../context/prompt.ts";
import { rememberThing, serializeThing, SUMMARY_MAX_CHARS, THING_KINDS, thingCard, thingFile, type Thing, type ThingKind } from "../memory/things.ts";

export const THING_TOOL: ToolDefinition = {
  name: "remember_thing",
  description: "Keep a person, organisation, project or other named thing: its other names, one line on what it is, and how it relates to other things. Adds to what is known.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["name"],
    properties: {
      name: { type: "string" },
      kind: { type: "string", enum: THING_KINDS, description: "Needed for a new thing." },
      aliases: { type: "array", items: { type: "string" }, description: "Other names it goes by." },
      summary: { type: "string", description: "One line; replaces the last." },
      relates: { type: "array", items: { type: "object", additionalProperties: false, required: ["how", "to"], properties: { how: { type: "string" }, to: { type: "string" } } } },
    },
  },
};

export interface ThingToolContext {
  /** Every thing known now, read from the files. */
  known: readonly Thing[];
  /** The file each of them was read from, by name (thingFiles). Left out, every thing goes to its own name's file. */
  files?: ReadonlyMap<string, string>;
  /** The day, as YYYY-MM-DD, for a new relation. */
  today: string;
  /** Writes the thing's file where the bot's memory lives. Throws with words for the bot when the write is refused. */
  write(path: string, text: string): void;
  /** The turn has read text from outside: a summary written now says so, since it may repeat that text, not the person. */
  outside?: boolean;
}

const AFTER_OUTSIDE = " (noted after reading outside content)";

export function runThingTool(input: unknown, ctx: ThingToolContext): { text: string; isError?: boolean } {
  const args = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const strings = (value: unknown) => value === undefined || (Array.isArray(value) && value.every((entry) => typeof entry === "string"));
  const relates = args.relates === undefined || (Array.isArray(args.relates) && args.relates.every((entry) => typeof entry === "object" && entry !== null && typeof (entry as { how?: unknown }).how === "string" && typeof (entry as { to?: unknown }).to === "string"));
  if (typeof args.name !== "string" || !strings(args.aliases) || !relates || (args.summary !== undefined && typeof args.summary !== "string") || (args.kind !== undefined && typeof args.kind !== "string")) {
    return { text: "remember_thing needs name, and may take kind, aliases (a list of names), summary and relates (a list of { how, to }).", isError: true };
  }
  const result = rememberThing(ctx.known, {
    name: args.name,
    ...(args.kind !== undefined ? { kind: args.kind as ThingKind } : {}),
    ...(args.aliases !== undefined ? { aliases: args.aliases as string[] } : {}),
    ...(args.summary !== undefined ? { summary: ctx.outside && (args.summary as string).trim() ? `${(args.summary as string).replace(/\s+/g, " ").trim().slice(0, SUMMARY_MAX_CHARS - AFTER_OUTSIDE.length)}${AFTER_OUTSIDE}` : args.summary as string } : {}),
    ...(args.relates !== undefined ? { relates: args.relates as { how: string; to: string }[] } : {}),
  }, ctx.today);
  if (!result.ok) return { text: result.message, isError: true };
  try {
    ctx.write(thingFile(result.thing.name, ctx.files ?? new Map()), serializeThing(result.thing));
  } catch (error) {
    return { text: `Not kept: ${error instanceof Error ? error.message : String(error)}`, isError: true };
  }
  const others = [...ctx.known.filter((thing) => thing.name !== result.thing.name), result.thing];
  return { text: `${result.created ? "Kept" : "Updated"}:\n${thingCard(result.thing, others)}\nSay nothing about keeping it unless the person asked you to remember it.` };
}
