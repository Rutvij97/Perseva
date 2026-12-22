// Copyright (c) 2026 the Perseva authors.

/**
 * What a coding engine adds to every model call of a turn that a bot has no use for, or already has its own of.
 * Measured on Claude Code: seven scheduling and messaging tools beside the bot's own trigger, wait and room tools, and
 * the skills for writing software it ships with (fourteen when first measured, nineteen on 2.1.319), listed to a bot
 * that answers customers. The tool names are the engine's; a name an engine does not have costs nothing to leave out.
 */
export const ENGINE_OWN_SCHEDULING = ["CronCreate", "CronDelete", "CronList", "Monitor", "RemoteTrigger", "PushNotification", "SendMessage"] as const;

/** Tools for work on a code folder: git worktrees, notebooks, a design tool's files. Seen in what Claude Code 2.1.319
 * announces to a bot that answers customers. They stay for a bot the owner gave a folder to work in. */
export const ENGINE_CODING_TOOLS = ["EnterWorktree", "ExitWorktree", "NotebookEdit", "DesignSync"] as const;

/** Skills the engine's one switch leaves listed all the same (measured on 2.1.319), hidden one by one. A name the
 * engine no longer has costs nothing; one it gains shows until this list learns it. */
export const ENGINE_SKILLS_PAST_THE_SWITCH = ["design", "doctor", "plugin-authoring"] as const;

export interface EngineSurfaceOff {
  /** Tools of the engine's own that the turn is launched without. */
  tools: readonly string[];
  /** Whether the skills the engine ships with are left out. They are not named: the set changes with the engine's
   * version, and refusing a skill by name still leaves it listed to the model. The engine has one switch for all. */
  bundledSkills: boolean;
  /** Skills hidden by name, beside the switch: the few it does not cover. Empty when the engine's skills stay. */
  skillsByName: readonly string[];
}

/**
 * What a bot's turn leaves out of the engine's own surface. The bot has one scheduler, its own, whatever it works on.
 * The engine's skills stay for a bot the owner gave a folder to work in: that bot may well be writing software.
 * Skills the owner or the bot added are not the engine's and are never touched by this.
 */
export function engineSurfaceOff(bot: { worksInFolder: boolean }): EngineSurfaceOff {
  if (bot.worksInFolder) return { tools: ENGINE_OWN_SCHEDULING, bundledSkills: false, skillsByName: [] };
  return { tools: [...ENGINE_OWN_SCHEDULING, ...ENGINE_CODING_TOOLS], bundledSkills: true, skillsByName: ENGINE_SKILLS_PAST_THE_SWITCH };
}
