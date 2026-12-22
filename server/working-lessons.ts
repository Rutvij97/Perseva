// The bot's "working" lessons: how it works for this person whatever the subject. They hold for every task, so they are
// put in every prompt rather than left in a skill the bot has to think to open.
import { WORKING_SKILL, WORKING_SKILL_MAX_CHARS } from "../core/learning/policy.ts";
import { readSkillFrontmatter } from "../shared/skill-md.ts";

export const WORKING_SKILL_RESERVED = `"${WORKING_SKILL}" is kept by the review of your finished work and cannot be written here. Put this in a skill for the kind of work it is about.`;

/** Whether a skill a bot is writing for itself is the one that rides in every prompt: only the review of its finished
 *  work, which stands on the person's own corrections, may write that one. */
export function writesWorkingSkill(skillMd: string, targetName?: string): boolean {
  const named = (name: string | undefined) => name?.trim().toLowerCase() === WORKING_SKILL;
  return named(targetName) || named(readSkillFrontmatter(skillMd)?.fields.name);
}

/** The skill's text without its frontmatter and its title. */
export function workingRules(skillMd: string): string {
  const body = skillMd.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").replace(/^\s*#[^\n]*\n/, "");
  return body.trim().slice(0, WORKING_SKILL_MAX_CHARS).trim();
}

export interface WorkingLessonsDeps {
  /** Whether the bot has the skill and it is switched on. */
  has(botId: string): boolean;
  read(botId: string): string | null | undefined;
}

/** What goes after the skills index: the rules, or nothing when the bot has learned none. */
export function workingLessons(botId: string, deps: WorkingLessonsDeps): string {
  if (!deps.has(botId)) return "";
  let rules = "";
  try { rules = workingRules(deps.read(botId) ?? ""); } catch { return ""; }
  return rules ? `\n\nHow you work, learned from this person's own corrections (your skill ${WORKING_SKILL}). These hold for every task:\n${rules}` : "";
}
