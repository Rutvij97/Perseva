// Copyright (c) 2026 the Perseva authors.
import type { HostLine } from "../../core/access/view.ts";
import { redactSecretsInText } from "../../shared/redact.ts";

/** A stored row of a conversation, as far as this module looks at it. */
export type StoredRow = { id: string; at: number; role: "user" | "bot"; kind?: string } & Record<string, unknown>;

/** The fields a plain message carries: a person's words, or a bot's reply to them. The app also keeps rows of the same
 * kind for its own people (a relay between bots, a summary of older messages, a message still queued, a card's caption)
 * and marks each with a field of its own. A row with any field not listed here is one of those, or something added
 * later that this list has not met, and is never shown to a client. */
export const PLAIN_MESSAGE_FIELDS: ReadonlySet<string> = new Set([
  "id", "at", "role", "kind", "text", "parentId", "replyToId", "sendId", "turnId", "via", "sender", "attachments", "reactions", "mime", "steered",
  "requestMessageId", "requestPending", "requestCancelled", "turnSucceeded", "turnTerminal", "turnCompletedAt", "savedSteps", "stoppedBy", "quickModel", "channelMode",
]);

const plain = (row: StoredRow): boolean => Object.entries(row).every(([field, value]) => value === undefined || PLAIN_MESSAGE_FIELDS.has(field));

/** A tool's own name: "Bash", "Read", "mcp__agents__note". The app also writes whole sentences into the same field for
 * notices to its own people; a name with a space in it is one of those. */
const TOOL_NAME = /^[\w.:-]{1,60}$/;

interface GoalRunCard { goal: string; status: string; list?: { done: number; total: number; items: readonly { text: string; status: string }[] } }

/** A conversation's rows as the client view may read them. Everything a client could be sent is decided here and in
 * core/access/view.ts, from these fields and no others. */
export function clientSourceLines(rows: readonly StoredRow[]): HostLine[] {
  const out: HostLine[] = [];
  for (const row of rows) {
    const base = { id: row.id, at: row.at, role: row.role };
    const kind = row.kind ?? "text";
    if (row.turnSucceeded === false && row.role === "bot") {
      out.push({ ...base, kind, failed: true });
    } else if (kind === "text") {
      if (typeof row.text === "string" && plain(row)) out.push({ ...base, kind, text: redactSecretsInText(row.text), ...(row.via === "api" ? { via: "client" } : {}) });
    } else if (kind === "goal.run") {
      const card = row.goalRun as GoalRunCard | undefined;
      if (card) {
        out.push({ ...base, kind, goal: {
          objective: redactSecretsInText(card.goal), status: card.status, done: card.list?.done ?? 0, total: card.list?.total ?? 0,
          items: (card.list?.items ?? []).map((item) => ({ text: redactSecretsInText(item.text), status: item.status })),
        } });
      }
    } else if (kind === "activity") {
      const tool = row.tool as { name?: unknown; itemId?: unknown } | undefined;
      // Only a call a provider reported carries an item id; a notice the app wrote itself does not.
      if (tool && typeof tool.itemId === "string" && typeof tool.name === "string" && TOOL_NAME.test(tool.name)) out.push({ ...base, kind, toolName: tool.name });
    }
  }
  return out;
}
