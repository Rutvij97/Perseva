// Copyright (c) 2026 the Perseva authors.
import type { ToolDefinition } from "../context/prompt.ts";
import { decideSoulChange, type SoulMode } from "../soul/soul.ts";

export const SOUL_TOOL: ToolDefinition = {
  name: "soul_update",
  description: "Revise your own soul: your voice, stance and how you work. Give the whole new text and why. The person sees the change and can undo it.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["new_text", "reason"],
    properties: {
      new_text: { type: "string", description: "The whole soul after the change." },
      reason: { type: "string", description: "One sentence the person reads." },
    },
  },
};

export interface SoulToolContext {
  current: string;
  mode: SoulMode;
  lastSelfChangeAt?: number;
  goalOpen: boolean;
  now: number;
  /** The turn has taken in words that are neither the person's nor the bot's own: the person is asked first. */
  afterOutsideText?: boolean;
  /** Writes the soul where the person's own edits are written, with its history and its undo. "pending": the person is
   * asked first, always so when `ask` is set. "trying": it is tried on the bot's recent replies first and written only
   * if it holds up. Throws with words for the bot when the write is refused. */
  apply(text: string, reason: string, ask: boolean): "applied" | "pending" | "trying";
}

export interface SoulToolResult {
  text: string;
  isError?: boolean;
  /** Set when the soul was written, or put to the person. */
  changed?: { text: string; reason: string; state: "applied" | "pending" | "trying" };
}

export function runSoulTool(input: unknown, ctx: SoulToolContext): SoulToolResult {
  const args = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  if (typeof args.new_text !== "string" || typeof args.reason !== "string") return { text: "soul_update needs new_text (the whole soul) and reason.", isError: true };
  const decision = decideSoulChange({
    current: ctx.current, proposed: args.new_text, reason: args.reason, mode: ctx.mode, goalOpen: ctx.goalOpen, now: ctx.now,
    ...(ctx.lastSelfChangeAt !== undefined ? { lastSelfChangeAt: ctx.lastSelfChangeAt } : {}),
  });
  if (!decision.ok) return { text: decision.message, isError: true };
  let state: "applied" | "pending" | "trying";
  try {
    state = ctx.apply(decision.text, decision.reason, ctx.afterOutsideText === true);
  } catch (error) {
    return { text: `Your soul was not changed: ${error instanceof Error ? error.message : String(error)}`, isError: true };
  }
  return {
    text: state === "applied"
      ? "Your soul is updated. The person has been shown the change and can undo it. Tell them in a sentence what you changed."
      : state === "trying"
        ? "The change is being tried on your recent replies first. It takes effect if they read no worse with it; you are told if it is not kept. Carry on; your soul stays as it was until then."
      : ctx.afterOutsideText
        ? "The change is with the person to approve, because this turn read things from outside before making it. Carry on; your soul stays as it was until they do."
        : "The change is with the person to approve. Carry on; your soul stays as it was until they do.",
    changed: { text: decision.text, reason: decision.reason, state },
  };
}
