// Copyright (c) 2026 the Perseva authors.
import type { ToolDefinition } from "../context/prompt.ts";
import { counts, editItems, finishGoal, openGoal, type Goal, type GoalResult, type ItemStatus } from "../goals/goal.ts";
import type { GoalStore } from "../goals/store.ts";

const ITEM_STATUSES: readonly ItemStatus[] = ["open", "doing", "done", "cancelled"];

export const GOAL_TOOLS: readonly ToolDefinition[] = [
  {
    name: "goal_open",
    description: "Open this conversation's goal with its task list. One goal per conversation; refused while one is running.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["objective", "done_when", "items"],
      properties: {
        objective: { type: "string" },
        done_when: { type: "string", description: "One sentence: what shows it is done." },
        items: { type: "array", items: { type: "string" }, description: "One item per piece of work; for 'all N', N items." },
      },
    },
  },
  {
    name: "goal_items",
    description: "Edit the goal's task list. Returns the whole list. At most one item is doing.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        add: { type: "array", items: { type: "object", additionalProperties: false, required: ["text"], properties: { text: { type: "string" }, parent_id: { type: "string" } } } },
        update: { type: "array", items: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string" }, status: { type: "string", enum: ITEM_STATUSES }, note: { type: "string" }, text: { type: "string" } } } },
        cancel: { type: "array", items: { type: "string" } },
        done_when: { type: "string", description: "Set what shows the goal is done, if it was opened without it." },
      },
    },
  },
  {
    name: "goal_finish",
    description: "End the goal. completed: no open items, evidence, delivered (the person has it) and checked (how you tried it). blocked: the exact blocker, twice.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["outcome"],
      properties: {
        outcome: { type: "string", enum: ["completed", "blocked"] }, evidence: { type: "string" }, blocker: { type: "string" },
        delivered: { type: "boolean" }, checked: { type: "string", enum: ["whole", "parts", "none"] },
      },
    },
  },
  {
    name: "goal_read",
    description: "Read the goal and its whole task list.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
];

export const GOAL_TOOL_NAMES: ReadonlySet<string> = new Set(GOAL_TOOLS.map((tool) => tool.name));

export interface GoalToolContext {
  store: GoalStore;
  conversationId: string;
  botId: string;
  now: number;
  newId: () => string;
}

export interface ToolResult {
  text: string;
  isError?: boolean;
  /** The goal as it stands after the call, when the call changed it. */
  changed?: Goal;
}

type Json = Record<string, unknown>;
const record = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] | null => (Array.isArray(value) && value.every((v) => typeof v === "string") ? value : null);

export function describeGoal(goal: Goal, note?: string): string {
  const c = counts(goal);
  const head = `Goal (${goal.status}): ${goal.objective}\nDone when: ${goal.doneWhen || "(not said)"}\nProgress: ${c.done} of ${c.total} done, ${c.open + c.doing} left.`;
  const lines = goal.items.map((item) => `- [${item.status}] ${item.text} (${item.id})${item.note ? ` — ${item.note}` : ""}`);
  return [head, ...lines, ...(note ? [note] : [])].join("\n");
}

function settle(ctx: GoalToolContext, result: GoalResult): ToolResult {
  if (!result.ok) return { text: result.goal ? `${result.message}\n${describeGoal(result.goal)}` : result.message, isError: true };
  ctx.store.save(result.goal);
  return { text: describeGoal(result.goal, result.note), changed: result.goal };
}

function itemEdits(args: Json): { ok: true; edits: Parameters<typeof editItems>[1] } | { ok: false; message: string } {
  const add = args.add === undefined ? [] : args.add;
  const update = args.update === undefined ? [] : args.update;
  const cancel = args.cancel === undefined ? [] : strings(args.cancel);
  if (!Array.isArray(add) || !add.every((a) => record(a) && typeof a.text === "string")) return { ok: false, message: "add is a list of { text, parent_id? }." };
  if (!Array.isArray(update) || !update.every((u) => record(u) && typeof u.id === "string" && (u.status === undefined || ITEM_STATUSES.includes(u.status as ItemStatus)))) {
    return { ok: false, message: `update is a list of { id, status?, note?, text? }; status is one of ${ITEM_STATUSES.join(", ")}.` };
  }
  if (!cancel) return { ok: false, message: "cancel is a list of item ids." };
  if (args.done_when !== undefined && typeof args.done_when !== "string") return { ok: false, message: "done_when is one sentence." };
  const doneWhen = typeof args.done_when === "string" ? args.done_when.trim() : "";
  if (!add.length && !update.length && !cancel.length && !doneWhen) return { ok: false, message: "Nothing to change: give add, update or cancel." };
  return {
    ok: true,
    edits: {
      add: (add as Json[]).map((a) => ({ text: a.text as string, ...(typeof a.parent_id === "string" ? { parentId: a.parent_id } : {}) })),
      update: (update as Json[]).map((u) => ({
        id: u.id as string,
        ...(u.status !== undefined ? { status: u.status as ItemStatus } : {}),
        ...(typeof u.note === "string" ? { note: u.note } : {}),
        ...(typeof u.text === "string" ? { text: u.text } : {}),
      })),
      cancel,
      ...(doneWhen ? { doneWhen } : {}),
    },
  };
}

export function runGoalTool(name: string, input: unknown, ctx: GoalToolContext): ToolResult {
  const args = record(input) ? input : {};
  const current = ctx.store.current(ctx.conversationId);
  if (name === "goal_open") {
    const items = strings(args.items);
    if (typeof args.objective !== "string" || typeof args.done_when !== "string" || !items) return { text: "goal_open needs objective, done_when and items (a list of strings).", isError: true };
    return settle(ctx, openGoal(current, { conversationId: ctx.conversationId, botId: ctx.botId, objective: args.objective, doneWhen: args.done_when, items, origin: "bot" }, ctx.now, ctx.newId));
  }
  if (name === "goal_read") return current ? { text: describeGoal(current) } : { text: "This conversation has no goal." };
  if (!current) return { text: "This conversation has no goal. Open one with goal_open.", isError: true };
  if (name === "goal_items") {
    const parsed = itemEdits(args);
    return parsed.ok ? settle(ctx, editItems(current, parsed.edits, ctx.now)) : { text: parsed.message, isError: true };
  }
  if (name === "goal_finish") {
    if (args.outcome === "completed") return settle(ctx, finishGoal(current, {
      outcome: "completed", evidence: typeof args.evidence === "string" ? args.evidence : "",
      ...(typeof args.delivered === "boolean" ? { delivered: args.delivered } : {}),
      ...(args.checked === "whole" || args.checked === "parts" || args.checked === "none" ? { checked: args.checked } : {}),
    }, ctx.now));
    if (args.outcome === "blocked") return settle(ctx, finishGoal(current, { outcome: "blocked", blocker: typeof args.blocker === "string" ? args.blocker : "" }, ctx.now));
    return { text: "outcome is completed or blocked.", isError: true };
  }
  return { text: `Unknown goal tool ${name}.`, isError: true };
}
