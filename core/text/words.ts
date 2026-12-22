// Copyright (c) 2026 the Perseva authors.

/** Scripts written with no space between words: Chinese, Japanese, Thai, Lao, Khmer, Burmese. U+30FC is the Japanese
 * long-vowel mark, which Unicode 16 files under no single script. */
const UNSPACED = "\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\u30FC\\p{sc=Thai}\\p{sc=Lao}\\p{sc=Khmer}\\p{sc=Myanmar}";
const PIECE = new RegExp(`[${UNSPACED}]+|(?:(?![${UNSPACED}])[\\p{L}\\p{N}])+`, "gu");
const STARTS_UNSPACED = new RegExp(`^[${UNSPACED}]`, "u");
const HIRAGANA_ONLY = /^[\p{sc=Hiragana}ー]+$/u;
/** The commonest Chinese characters that carry grammar and not meaning. */
const GRAMMAR = new Set("的是了在我你他她它们这那有和就不吗呢吧也都很什么谁");

/** Whether a text begins in a script written with no space between words. */
export function unspaced(text: string): boolean {
  return STARTS_UNSPACED.test(text);
}

/** The runs of letters and digits in a text, lower-cased; a run in a script without spaces is never joined to one in a
 * script with them. */
export function runs(text: string): string[] {
  return text.toLowerCase().match(PIECE) ?? [];
}

/** What stands for the words of a run in a script without spaces: each pair of neighbouring characters, leaving out the
 * pairs that are grammar alone. A pair is found again wherever the same word is written, whatever stands around it. */
export function pairs(run: string): string[] {
  const chars = [...run];
  const out: string[] = [];
  for (let i = 0; i + 1 < chars.length; i++) {
    const pair = chars[i]! + chars[i + 1]!;
    if (HIRAGANA_ONLY.test(pair) || GRAMMAR.has(chars[i]!) || GRAMMAR.has(chars[i + 1]!)) continue;
    out.push(pair);
  }
  return out;
}
