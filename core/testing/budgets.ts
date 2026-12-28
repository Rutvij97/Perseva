// Copyright (c) 2026 the Perseva authors.
import { APP_PROBLEMS_BUDGET, LONG_COMMANDS_BUDGET, SKILLS_BUDGET, YOUR_INSTALL_BUDGET } from "../context/rules.ts";

/**
 * Characters of each part of the prompt of a new bot on the harness, by its heading, with about a tenth to spare over
 * what such a prompt takes. A part past its line, or a heading with no line, is a failure wherever a prompt is checked
 * against these. They hold a new bot's prompt where it is; they are not targets to reach.
 */
export const NEW_BOT_PART_BUDGETS: Readonly<Record<string, number>> = {
  "Identity": 120,
  "Standing instructions (SOUL.md)": 600,
  "Long-running commands": LONG_COMMANDS_BUDGET + 30,
  "Data": 1_220,
  "Email": 360,
  "Meetings": 350,
  "Team and who is speaking": 3_850,
  "Credentials": 3_300,
  "Just do it": 430,
  "Recall": 640,
  "Routines": 3_700,
  "Profile changes": 1_130,
  "Skills": SKILLS_BUDGET + 30,
  "Team memory": 340,
  "How to reply": 3_450,
  "Where you run": YOUR_INSTALL_BUDGET + 30,
  "This running Perseva": 900,
  "When Perseva does not work": APP_PROBLEMS_BUDGET + 30,
  "Goals and tasks": 980,
  "Asking": 730,
  "Keeping what matters": 1_030,
  "Your soul": 730,
  "Teammates": 630,
  "How you work": 1_850,
  "File locations": 1_540,
  "Surface": 1_560,
  "Team availability": 100,
  "Memory": 2_550,
  // What varies from turn to turn. A new bot has little of it; these are the most each may take at the smallest slab.
  "Goal": 1_500,
  "Working memory": 1_500,
  "Recalled from memory": 2_000,
};
/** The whole prompt of a new bot on the harness. It was 29,100 until the part that says whose machine the bot is on
 * was added (about 520 characters with its heading; measured and kept), and 29,650 until
 * the part that has a bot report the app's own faults first (about 560; kept on one real-engine check on a person's
 * server, where a bot told a screen did not work had reported nothing), and 30,210 until the part that tells a bot which
 * running Perseva it is inside, so it does not stop it or take its port (about 440; asked for by the owner). */
export const NEW_BOT_PROMPT_BUDGET = 30_660;

/** The parts of a composed prompt, by heading, with the characters each takes (its heading included). */
export function partSizes(prompt: string): { heading: string; chars: number }[] {
  return prompt.split(/^(?=# )/m).filter((part) => part.trim()).map((part) => ({ heading: /^# (.+)$/m.exec(part)?.[1]?.trim() ?? "", chars: part.trimEnd().length }));
}

/** What of a new bot's prompt is over its budget, or has none. Empty when all of it holds. */
export function overBudget(prompt: string): string[] {
  const problems: string[] = [];
  for (const { heading, chars } of partSizes(prompt)) {
    const budget = NEW_BOT_PART_BUDGETS[heading];
    if (budget === undefined) problems.push(`"${heading}" has no budget (${chars} characters)`);
    else if (chars > budget) problems.push(`"${heading}" is ${chars} characters, over its ${budget}`);
  }
  if (prompt.length > NEW_BOT_PROMPT_BUDGET) problems.push(`the whole prompt is ${prompt.length} characters, over its ${NEW_BOT_PROMPT_BUDGET}`);
  return problems;
}
