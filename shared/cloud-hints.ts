/** The onboarding hint a Cloud's welcome records when it is done: the app opens on the Chief's chat from then on. */
export const CLOUD_WELCOME_DONE = "cloud-welcome-done";

/** On a Team Cloud, the welcome's own record (shown, done, hidden) is each person's: one admin finishing it ends it for
 * nobody else. Its steps (an AI connected, files) stay the team's, since they are facts about the team's Cloud. */
export const TEAM_PERSONAL_HINTS: ReadonlySet<string> = new Set(["cloud-welcome-shown", CLOUD_WELCOME_DONE, "cloud-setup-hidden"]);
