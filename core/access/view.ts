// Copyright (c) 2026 the Perseva authors.
import type { Share } from "./access.ts";

/** What the host has for one line of a conversation. Only the fields named here are ever looked at. */
export interface HostLine {
  id: string;
  at: number;
  role: "user" | "bot";
  kind: string;
  text?: string;
  /** How a person's line arrived; "client" marks the client's own. */
  via?: string;
  toolName?: string;
  /** The turn this line closes did not produce an answer. What went wrong stays with the owner. */
  failed?: boolean;
  goal?: { objective: string; status: string; done: number; total: number; items?: readonly { text: string; status: string }[] };
}

/** Everything a client is ever sent about a conversation. A field not in this type cannot reach a client: no cost, no model,
 * no tool input or output, no card, no digest, no memory, no id of anything they were not shown. */
export type ClientLine =
  | { id: string; at: number; from: "you" | "assistant" | "team"; text: string }
  | { id: string; at: number; from: "assistant"; activity: string }
  | { id: string; at: number; from: "assistant"; notice: "no-answer" }
  | { id: string; at: number; from: "assistant"; goal: { objective: string; status: string; done: number; total: number; items: { text: string; status: string }[] } };

export const LINE_MAX_CHARS = 20_000;

/** A conversation as its client may see it. Tool activity appears only as the tool's name, and only when the owner allowed
 * it; a goal appears as its objective, state and list; a turn that failed appears as a bare notice, never with its error;
 * everything else that is not a plain message is left out. */
export function projectForClient(lines: readonly HostLine[], share: Pick<Share, "can" | "showToolActivity" | "revokedAt">): ClientLine[] {
  if (!share.can.view || share.revokedAt !== undefined) return [];
  const out: ClientLine[] = [];
  for (const line of lines) {
    if (line.failed) {
      // A failed turn can leave several rows behind; the client is told once.
      const last = out.at(-1);
      if (line.role === "bot" && !(last && "notice" in last)) out.push({ id: line.id, at: line.at, from: "assistant", notice: "no-answer" });
    } else if (line.kind === "text" && line.text?.trim()) {
      out.push({ id: line.id, at: line.at, from: line.role === "bot" ? "assistant" : line.via === "client" ? "you" : "team", text: line.text.slice(0, LINE_MAX_CHARS) });
    } else if (line.kind === "goal.run" && line.goal) {
      out.push({ id: line.id, at: line.at, from: "assistant", goal: {
        objective: line.goal.objective, status: line.goal.status, done: line.goal.done, total: line.goal.total,
        items: (line.goal.items ?? []).map((item) => ({ text: item.text, status: item.status })),
      } });
    } else if (line.kind === "activity" && share.showToolActivity && line.role === "bot" && line.toolName) {
      out.push({ id: line.id, at: line.at, from: "assistant", activity: line.toolName.slice(0, 80) });
    }
  }
  return out;
}

/** A share as its holder sees it in their list. */
export interface ClientShare {
  id: string;
  title: string;
  assistant: string;
  can: { view: boolean; comment: boolean; chat: boolean };
}
