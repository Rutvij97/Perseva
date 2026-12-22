// Copyright (c) 2026 the Perseva authors.

/** Month names in English, German and Brazilian Portuguese, whole and as commonly shortened, to the month's number. */
const MONTHS: Readonly<Record<string, number>> = Object.fromEntries([
  "january jan januar jän janeiro", "february feb februar fevereiro fev", "march mar märz maerz mrz março marco",
  "april apr abril abr", "may mai maio", "june jun juni junho", "july jul juli julho",
  "august aug agosto ago", "september sep sept setembro set", "october oct oktober okt outubro out",
  "november nov novembro", "december dec dezember dez dezembro",
].flatMap((names, at) => names.split(" ").map((name): [string, number] => [name, at + 1])));

const MONTH = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
const ISO = /(?<![\p{L}\p{N}])(\d{4})-(\d{1,2})-(\d{1,2})(?![\p{L}\p{N}])/gu;
const DAY_FIRST = new RegExp(`(?<![\\p{L}\\p{N}])(\\d{1,2})(?:st|nd|rd|th|\\.|º)?\\s+(?:of\\s+|de\\s+)?(${MONTH})\\.?,?\\s+(?:de\\s+)?(\\d{4})(?![\\p{L}\\p{N}])`, "giu");
const MONTH_FIRST = new RegExp(`(?<![\\p{L}\\p{N}])(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?![\\p{L}\\p{N}])`, "giu");

/**
 * Each calendar date a text names, as one word that is the same however the date was written: 2030-07-03, 3 July 2030,
 * July 3rd, 2030, 3. Juli 2030 and 3 de julho de 2030 all give the same word. A date written with numbers and strokes
 * alone (03/07/2030) is left out: it reads as two different days in two countries.
 */
export function dateWords(text: string): string[] {
  const out = new Set<string>();
  const add = (year: string, month: number, day: string) => {
    const d = Number(day);
    if (month >= 1 && month <= 12 && d >= 1 && d <= 31) out.add(`date${year}${String(month).padStart(2, "0")}${String(d).padStart(2, "0")}`);
  };
  for (const found of text.matchAll(ISO)) add(found[1]!, Number(found[2]), found[3]!);
  for (const found of text.matchAll(DAY_FIRST)) add(found[3]!, MONTHS[found[2]!.toLowerCase()] ?? 0, found[1]!);
  for (const found of text.matchAll(MONTH_FIRST)) add(found[3]!, MONTHS[found[1]!.toLowerCase()] ?? 0, found[2]!);
  return [...out];
}
