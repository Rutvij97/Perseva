// Copyright (c) 2026 the Perseva authors.

/**
 * A change a bot makes in a step that the engine can only load in a new one: a connection it added, a server it
 * restarted. Left alone, the bot ends by asking the person to "send anything" so that a next turn happens. Here the
 * host starts that next step itself, so the work goes on without the person.
 */
export const ARRIVALS_PER_PERSON_MESSAGE = 2;
export const ARRIVAL_WHAT_MAX_CHARS = 120;

/** What the bot is told in the step that made the change, in place of "on your next turn". */
export const ARRIVES_NEXT_STEP = "Its tools arrive in your next step, which starts by itself as soon as this one ends. They cannot be found or called in this step, so do not look for them: finish this step now, and do not ask the person to send a message.";
export const RESTARTS_NEXT_STEP = "This step keeps talking to the old process. Your next step starts the new code, and it starts by itself as soon as this one ends: finish this step now.";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, ARRIVAL_WHAT_MAX_CHARS);

/** The changes waiting to be told, without repeats and without anything empty. */
export function arrivals(held: readonly string[], what: string): string[] {
  const line = oneLine(what);
  return !line || held.includes(line) ? [...held] : [...held, line];
}

/** Whether the host may start one more step by itself for an arrival, given how many it started since the person last wrote. */
export const mayContinue = (started: number): boolean => started < ARRIVALS_PER_PERSON_MESSAGE;

/** What starts the step the host begins. It is the host speaking, not the person. */
export function arrivalText(what: readonly string[]): string {
  return `[Perseva: what you changed in your last step is loaded now (${what.join("; ")}). This is not a message from the person.]\n\nCarry on with the work it was for.`;
}
