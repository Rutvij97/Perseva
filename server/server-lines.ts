// The lines the server writes for a person to read (a bot's line, a status row, a card, a notification) come from the
// app's words, under "server." in src/locales/en.json. The packaged server bundles only those keys
// (scripts/server-locale-plugin.mjs). Text only a model reads never comes from here.
import en from "../src/locales/en.json" with { type: "json" };

export type ServerLineKey = Extract<keyof typeof en, `server.${string}`>;

const ENGLISH: Partial<Record<string, string>> = en;

/** The line, with each `{name}` filled from `params`. `_language` is the reader's language tag, which callers still pass. */
export function serverLine(_language: string | undefined, key: ServerLineKey, params?: Readonly<Record<string, string | number>>): string {
  const template = ENGLISH[key] ?? key;
  return params ? template.replace(/\{(\w+)\}/g, (match, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : match)) : template;
}

const escaped = (text: string) => text.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
const matchers = new Map<string, RegExp>();
/** A line's template as a pattern: its words as written, any text where a `{name}` goes. */
function matcherOf(template: string): RegExp {
  let matcher = matchers.get(template);
  if (!matcher) {
    matcher = new RegExp(["^", template.split(/\{\w+\}/).map(escaped).join("[\\s\\S]+"), "$"].join(""));
    matchers.set(template, matcher);
  }
  return matcher;
}

/** Whether `text` is this line, whatever its `{names}` were filled with: for code that reads a line back (a monitor
 * skipping its own notes). */
export function isServerLine(key: ServerLineKey, text: string): boolean {
  const template = ENGLISH[key];
  return template !== undefined && matcherOf(template).test(text);
}

let languageOf: (threadId: string) => string | undefined = () => undefined;
/** Where the server learns which language a conversation's lines are written in: its person's, else the place's
 * (server/index.ts sets this at start). Before that, and in tests that set none, English. */
export function setConversationLanguage(resolver: (threadId: string) => string | undefined): void {
  languageOf = resolver;
}
/** The language a line in this conversation is written in, for code with no person or language of its own at hand. */
export const conversationLanguage = (threadId: string): string | undefined => languageOf(threadId);

/** The language a line for this person is written in: their app's, else the place's (host/person-languages.ts).
 * Undefined reads as English. */
export type LineLanguage = (person?: string) => string | undefined;
