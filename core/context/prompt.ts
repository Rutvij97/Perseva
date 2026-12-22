// Copyright (c) 2026 the Perseva authors.

export interface PromptPart {
  id: string;
  /** Rendered as the section's heading. */
  label: string;
  text: string;
  /** Most characters this part may take. Over it, the build fails; nothing is cut silently. */
  budget?: number;
}

export interface ComposeInput {
  /** Identical on every turn of a conversation: the cached prefix. */
  stable: readonly PromptPart[];
  /** Per turn, delivered with the message. */
  volatile: readonly PromptPart[];
  stableBudget?: number;
}

export interface PartReceipt {
  id: string;
  chars: number;
  budget?: number;
}

export type ComposeProblem =
  | { kind: "duplicate-id"; id: string }
  | { kind: "over-budget"; id: string; chars: number; budget: number }
  | { kind: "stable-over-budget"; chars: number; budget: number }
  | { kind: "empty-label"; id: string };

export type Composed =
  | { ok: true; stable: string; volatile: string; receipt: { stable: PartReceipt[]; volatile: PartReceipt[] } }
  | { ok: false; problems: ComposeProblem[] };

const render = (part: PromptPart) => `# ${part.label.trim()}\n${part.text.trim()}`;

function check(parts: readonly PromptPart[], seen: Set<string>, problems: ComposeProblem[]): PromptPart[] {
  const kept: PromptPart[] = [];
  for (const part of parts) {
    if (seen.has(part.id)) { problems.push({ kind: "duplicate-id", id: part.id }); continue; }
    seen.add(part.id);
    if (!part.text.trim()) continue;
    if (!part.label.trim()) { problems.push({ kind: "empty-label", id: part.id }); continue; }
    const chars = render(part).length;
    if (part.budget !== undefined && chars > part.budget) problems.push({ kind: "over-budget", id: part.id, chars, budget: part.budget });
    kept.push(part);
  }
  return kept;
}

/** Builds the prompt as labelled sections. The same input always gives the same bytes. */
export function compose(input: ComposeInput): Composed {
  const problems: ComposeProblem[] = [];
  const seen = new Set<string>();
  const stableParts = check(input.stable, seen, problems);
  const volatileParts = check(input.volatile, seen, problems);
  const stable = stableParts.map(render).join("\n\n");
  if (input.stableBudget !== undefined && stable.length > input.stableBudget) problems.push({ kind: "stable-over-budget", chars: stable.length, budget: input.stableBudget });
  if (problems.length) return { ok: false, problems };
  const receipt = (parts: PromptPart[]): PartReceipt[] => parts.map((part) => ({ id: part.id, chars: render(part).length, ...(part.budget !== undefined ? { budget: part.budget } : {}) }));
  return { ok: true, stable, volatile: volatileParts.map(render).join("\n\n"), receipt: { stable: receipt(stableParts), volatile: receipt(volatileParts) } };
}

/** A sentence shorter than this is too ordinary to call a rule said twice ("Do not guess."). */
export const REPEAT_MIN_CHARS = 60;

/** Says no rule twice: a sentence already said by an earlier part is left out of every later one, word for word the same
 * and nothing looser. The first place a rule is said keeps it. The same parts always give the same result, so a prefix
 * built from them stays byte-identical from turn to turn. */
export function withoutRepeats(parts: readonly PromptPart[], said: Set<string> = new Set()): PromptPart[] {
  return parts.map((part) => {
    // Sentences and what separates them, alternating, so what is kept is kept exactly as it was written.
    const pieces = part.text.split(/((?<=[.!?])\s+|\n+)/);
    let text = "";
    for (let at = 0; at < pieces.length; at += 2) {
      const sentence = pieces[at]!;
      // A rule said once in a sentence and once as a list item is the same rule.
      const key = sentence.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, "").replace(/\s+/g, " ");
      if (key.length >= REPEAT_MIN_CHARS) {
        if (said.has(key)) continue;
        said.add(key);
      }
      text += sentence + (pieces[at + 1] ?? "");
    }
    return text === part.text ? part : { ...part, text };
  });
}

/** What a conversation's engine session has already been sent, so a turn carries only what changed. */
export interface Delivered {
  /** Volatile part id to the text last delivered. */
  parts: Record<string, string>;
  /** Memory items in the conversation since its last compression. */
  memoryItems: string[];
}

export const nothingDelivered = (): Delivered => ({ parts: {}, memoryItems: [] });
export interface MemoryItem {
  id: string;
  text: string;
}

/** Memory items not yet in the conversation, best first, within the budget. An item already sent is never sent again. */
export function newMemoryItems(ranked: readonly MemoryItem[], delivered: Delivered, budgetChars: number): { items: MemoryItem[]; delivered: Delivered; cut: number } {
  const already = new Set(delivered.memoryItems);
  const items: MemoryItem[] = [];
  let used = 0;
  let cut = 0;
  for (const item of ranked) {
    if (already.has(item.id)) continue;
    if (used + item.text.length > budgetChars) { cut += 1; continue; }
    items.push(item);
    already.add(item.id);
    used += item.text.length;
  }
  return { items, delivered: { ...delivered, memoryItems: [...already] }, cut };
}

/** After a compression or a tidy that removed memory blocks, those items may be sent again. */
export function forgetDelivered(delivered: Delivered, what: "all" | readonly string[]): Delivered {
  if (what === "all") return nothingDelivered();
  const gone = new Set(what);
  return { ...delivered, memoryItems: delivered.memoryItems.filter((id) => !gone.has(id)) };
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: unknown;
}

export const kitChars = (tools: readonly ToolDefinition[]) => tools.reduce((sum, tool) => sum + JSON.stringify(tool).length, 0);
