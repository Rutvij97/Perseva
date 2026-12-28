import { greetingName } from "../shared/greeting-name.ts";
import { serverLine } from "./server-lines.ts";

/** The answers a blank bot's greeting offers on its setup card. Picking one sets the bot up for its words, as
 * `/setup <words>` would; the client sends the words, never a position, so these may change freely. */
const SETUP_CHOICES: readonly string[] = ["Research and digging into topics", "Keeping an eye on things for me", "Email, calendar and messages",
  "Bookings, shopping and errands", "Data, spreadsheets and reports"];

export function setupChoices(_language?: string): string[] {
  return [...SETUP_CHOICES];
}

/** The fixed answers are in this language: they are English. */
export function hasSetupChoices(language?: string): boolean {
  return /^en(?:-|$)/i.test(language?.trim() || "en");
}

/** `person`: the name the person gave, greeted by greetingName; absent or blank, the greeting names no one. */
export function initialGreeting(name: string, language?: string, person?: string): string {
  const who = greetingName(person);
  return who ? serverLine(language, "server.greeting.firstNamed", { person: who, name }) : serverLine(language, "server.greeting.first", { name });
}

/** What the bot says the moment Set me up is pressed: no model is asked, so it is a fixed line. */
export const setupRequestLine = (language?: string): string => serverLine(language, "server.greeting.setUp");

/** The seeded message; a function language is read now, so a language changed in Settings reaches the next new bot.
 * `offerSetup`: the bot has no role or instructions yet, so its greeting carries the setup card and its answers. */
export function initialGreetingMessage(name: string, language: string | (() => string), offerSetup = false, person?: string) {
  const spoken = typeof language === "function" ? language() : language;
  const text = initialGreeting(name, spoken, person);
  return { role: "bot", kind: "text", text, ...(offerSetup ? { setupOffer: true as const, setupChoices: setupChoices(spoken) } : {}) } as const;
}
