import { disabledNativeSkillNames } from "../native-skill-choices.ts";

// Built-in Claude Code tools that work only in Claude Code's own terminal or app, yet ride every model call of a bot turn at
// about 4,900 tokens: Workflow runs in the background, which a turn turns off, and needs a person opting in at /workflows;
// ScheduleWakeup paces a /loop, where a bot has wait_until; ReportFindings draws in a host UI there is none of; ListAgents
// lists this machine's other Claude sessions. An engine or a guest turn that lists its own tools has left them out already,
// and a bot that inherits this machine's setup keeps them.
export const BUILT_INS_NO_BOT_CAN_USE = ["Workflow", "ScheduleWakeup", "ReportFindings", "ListAgents"] as const;

export function unusableBuiltIns(turn: { isolated: boolean; listsTools: boolean; guest: boolean }): readonly string[] {
  return turn.isolated && !turn.listsTools && !turn.guest ? BUILT_INS_NO_BOT_CAN_USE : [];
}

/** The tools a confined turn is launched with: the ones every confined turn has, less those this turn is kept from. */
export function guestTools(all: readonly string[], off: readonly string[] | undefined): string[] {
  return all.filter((tool) => !off?.includes(tool));
}

/** A deny rule per native skill this bot switched off: Claude Code then refuses that skill both as a tool call and as a typed /name. */
export function claudeDisabledNativeSkillRules(botId: string | undefined): string[] {
  return botId ? disabledNativeSkillNames(botId).map((name) => `Skill(${name})`) : [];
}

/** Settings that leave the skills Claude Code ships with out of a turn: its own switch, `disableBundledSkills`, and
 * `skillOverrides` for the named ones the switch does not cover. A deny rule per skill only refuses the call and leaves
 * every one of them listed to the model (seen on 2.1.319). Nothing when the turn did not ask, or lists its own tools. */
export function withoutEngineSkills(names: readonly string[] | undefined, applies: boolean): Record<string, unknown> {
  if (!names || !applies) return {};
  return { disableBundledSkills: true, ...(names.length ? { skillOverrides: Object.fromEntries(names.map((name) => [name, "off"])) } : {}) };
}
