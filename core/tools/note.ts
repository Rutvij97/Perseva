// Copyright (c) 2026 the Perseva authors.
import type { ToolDefinition } from "../context/prompt.ts";
import { addNote, type NoteKind } from "../memory/short-term.ts";
import type { ShortTermStore } from "../memory/store.ts";

export const NOTE_TOOL: ToolDefinition = {
  name: "note",
  description: "Keep something past this turn: a decision just made, or the state of long work (replaces the last state). It stays in view when older messages are gone.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["kind", "text"],
    properties: {
      kind: { type: "string", enum: ["decision", "state"] },
      text: { type: "string", description: "One or two plain sentences." },
    },
  },
};

export interface NoteToolContext {
  store: ShortTermStore;
  conversationId: string;
  now: number;
  /** The turn has read text from outside: the note says so wherever it is shown again. */
  outside?: boolean;
}

export function runNoteTool(input: unknown, ctx: NoteToolContext): { text: string; isError?: boolean } {
  const args = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  if ((args.kind !== "decision" && args.kind !== "state") || typeof args.text !== "string") return { text: 'note needs kind ("decision" or "state") and text.', isError: true };
  const kind: NoteKind = args.kind;
  const result = addNote(ctx.store.get(ctx.conversationId, ctx.now), kind, args.text, ctx.now, ctx.outside === true);
  if (!result.ok) return { text: result.message, isError: true };
  ctx.store.save(result.memory);
  ctx.store.archive(ctx.conversationId, result.leaving, "decision");
  return { text: kind === "state" ? "Kept as the state of the work." : `Kept. Decisions in view: ${result.memory.decisions.length}.` };
}
