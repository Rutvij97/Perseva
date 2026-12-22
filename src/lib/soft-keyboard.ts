// A phone's keyboard, read through a hidden field for a surface that is a picture (a page in the browser panel, a
// bot's desktop). Such a keyboard sends most keys as edits to the field, not as key events, and its Backspace does
// nothing in an empty field: the field holds one invisible character, so a deletion always has something to delete.

/** The one character the field holds between edits. */
export const INPUT_SENTINEL = "​";

type Field = HTMLTextAreaElement | HTMLInputElement;

/** Empties the field back to its sentinel, the caret after it. */
export function resetSoftInput(field: Field): void {
  field.value = INPUT_SENTINEL;
  field.setSelectionRange(INPUT_SENTINEL.length, INPUT_SENTINEL.length);
}

export const withoutSentinel = (text: string): string => text.replace(INPUT_SENTINEL, "");

/** What to send for a field whose text went from `sent` to `now` (both without the sentinel): how many characters to
 * take back, then what to type. A keyboard that is still composing a word rewrites it as it goes, and each rewrite is
 * sent as it happens, so the far side never waits for the word to be finished. */
export function typedDelta(sent: string, now: string): { back: number; text: string } {
  const before = [...sent], after = [...now];
  let same = 0;
  while (same < before.length && same < after.length && before[same] === after[same]) same += 1;
  return { back: before.length - same, text: after.slice(same).join("") };
}
