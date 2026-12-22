// Copyright (c) 2026 the Perseva authors.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { unused, UNUSED_SKILL_DAYS, type SkillUse } from "../../core/learning/policy.ts";
import { writeFileAtomic } from "../atomic.ts";

/**
 * Learned skills a bot stopped using are put away. A skill is a rule the bot reads at the start of every task of its
 * kind; one that no task has called for in a month is weight in every prompt. Putting away is turning off, never
 * deleting, and the person is shown it with Undo.
 */
export interface ShelfSkill {
  name: string;
  /** Written by the bot from its own work, as against imported or shared. */
  learned: boolean;
  enabled: boolean;
  /** When it was written, in milliseconds, when known. */
  writtenAt?: number;
}

export interface SkillShelfDeps {
  statePath: string;
  /** Whether this bot's unused skills are put away at all. */
  on: (botId: string) => boolean;
  skills: (botId: string) => ShelfSkill[];
  /** Turns the skill off, or asks the person to, in the conversation given. False when neither happened. */
  putAway: (botId: string, threadId: string, name: string, days: number) => boolean;
  now?: () => number;
  log?: (line: string) => void;
}

export const SWEEP_EVERY_MS = 24 * 60 * 60_000;
export const PUT_AWAY_PER_SWEEP = 2;

type Uses = Record<string, SkillUse>;
interface State { bots: Record<string, { sweptAt?: number; skills: Uses }> }

/** One line per tool call of a turn: what a skill being loaded leaves behind. */
export function toolRows(messages: readonly { kind?: string; turnId?: string; tool?: { name?: string; input?: string; summary?: string; setup?: boolean } }[], turnId: string): string[] {
  return messages.filter((message) => message.kind === "activity" && message.turnId === turnId && message.tool?.name && !message.tool.setup)
    .map((message) => [message.tool!.name, message.tool!.input, message.tool!.summary].filter(Boolean).join(" "));
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether a tool call names the skill: its name standing by itself, not inside a longer name. */
export const namesSkill = (row: string, name: string): boolean => new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`, "i").test(row);

export function createSkillShelf(deps: SkillShelfDeps) {
  const now = deps.now ?? Date.now;
  const load = (): State => {
    try {
      const parsed = JSON.parse(readFileSync(deps.statePath, "utf8")) as State;
      return parsed && typeof parsed === "object" && parsed.bots && typeof parsed.bots === "object" ? parsed : { bots: {} };
    } catch {
      return { bots: {} };
    }
  };
  const state = load();
  const save = () => {
    try {
      mkdirSync(dirname(deps.statePath), { recursive: true, mode: 0o700 });
      writeFileAtomic(deps.statePath, JSON.stringify(state), { mode: 0o600 });
    } catch (error) {
      deps.log?.(`skill shelf: could not save (${error instanceof Error ? error.message : "unknown"})`);
    }
  };

  /** Brings what is kept in line with the skills the bot has now: a new one starts its clock, one that is gone or off is forgotten. */
  const reconcile = (botId: string): { uses: Uses; changed: boolean } => {
    const kept = (state.bots[botId] ??= { skills: {} });
    const live = new Map(deps.skills(botId).filter((skill) => skill.learned && skill.enabled).map((skill) => [skill.name, skill]));
    let changed = false;
    for (const name of Object.keys(kept.skills)) if (!live.has(name)) { delete kept.skills[name]; changed = true; }
    // The clock starts when the shelf first sees the skill, never earlier: a skill is not put away for time nobody was counting.
    for (const [name, skill] of live) if (!kept.skills[name]) { kept.skills[name] = { learnedAt: Math.max(skill.writtenAt ?? 0, now() - 1) }; changed = true; }
    return { uses: kept.skills, changed };
  };

  return {
    /**
     * A turn of the bot's ended. The skills its tool calls named count as used now. With `sweep`, and at most once a
     * day, up to a few skills unused for the whole period are put away in this conversation. Returns their names.
     */
    noteTurn(botId: string, threadId: string, rows: readonly string[], options: { sweep: boolean }): string[] {
      if (!deps.on(botId)) return [];
      const { uses, changed } = reconcile(botId);
      let dirty = changed;
      for (const name of Object.keys(uses)) {
        if (rows.some((row) => namesSkill(row, name))) { uses[name]!.usedAt = now(); dirty = true; }
      }
      const kept = state.bots[botId]!;
      const away: string[] = [];
      if (options.sweep && now() - (kept.sweptAt ?? 0) >= SWEEP_EVERY_MS) {
        kept.sweptAt = now();
        dirty = true;
        const stale = Object.entries(uses).filter(([, use]) => unused(use, now())).sort((a, b) => Math.max(a[1].learnedAt, a[1].usedAt ?? 0) - Math.max(b[1].learnedAt, b[1].usedAt ?? 0));
        for (const [name] of stale.slice(0, PUT_AWAY_PER_SWEEP)) {
          let done = false;
          try { done = deps.putAway(botId, threadId, name, UNUSED_SKILL_DAYS); } catch (error) { deps.log?.(`skill shelf: ${botId}: could not put away "${name}" (${error instanceof Error ? error.message : "unknown"})`); }
          if (!done) continue;
          // Put away, or put to the person: either way it is not raised again until another full period has passed.
          uses[name]!.usedAt = now();
          away.push(name);
          deps.log?.(`skill shelf: ${botId}: put away "${name}", unused for ${UNUSED_SKILL_DAYS} days`);
        }
      }
      if (dirty) save();
      return away;
    },
    dropBot(botId: string): void {
      if (state.bots[botId]) { delete state.bots[botId]; save(); }
    },
    /** What is kept for a bot, for a test and for the owner's reading. */
    uses: (botId: string): Readonly<Uses> => ({ ...state.bots[botId]?.skills }),
  };
}
