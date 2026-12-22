// The phone's bot list has no room for a heading over every department, so the departments are chips above the list:
// All, Unread, then one a department. A chip filters the list, which is drawn flat, with no headings.
import { botShowsUnread } from "./bot-unread";
import { t } from "./i18n";

type ChipBot = Parameters<typeof botShowsUnread>[0] & { hidden?: boolean; section?: string };

/** "all", "unread", or a department by its name behind "dept:". */
export type PhoneChip = string;
export const deptChip = (name: string): PhoneChip => `dept:${name}`;

export interface PhoneChipItem { id: PhoneChip; label: string; count?: number }

/** The chips for these bots: All, Unread with how many (when any), then each department that has a bot, in the
 * person's own order of departments. No chips at all when there is nothing to choose between. */
export function phoneChips(bots: readonly ChipBot[], sections: readonly string[] = []): PhoneChipItem[] {
  const shown = bots.filter((bot) => !bot.hidden);
  const unread = shown.filter(botShowsUnread).length;
  const used = new Set(shown.map((bot) => bot.section).filter((name): name is string => Boolean(name)));
  const departments = [...sections.filter((name) => used.has(name)), ...[...used].filter((name) => !sections.includes(name))];
  if (unread === 0 && departments.length === 0) return [];
  return [
    { id: "all", label: t("phone.chip.all") },
    ...(unread > 0 ? [{ id: "unread", label: t("phone.chip.unread"), count: unread }] : []),
    ...departments.map((name) => ({ id: deptChip(name), label: name })),
  ];
}

/** The chip in force: the one chosen while it is still offered, else All. */
export const activeChip = (chosen: PhoneChip, chips: readonly PhoneChipItem[]): PhoneChip => (chips.some((chip) => chip.id === chosen) ? chosen : "all");

/** Whether a chip's list holds this bot. */
export function chipKeeps(chip: PhoneChip, bot: ChipBot): boolean {
  if (chip === "all") return true;
  if (chip === "unread") return botShowsUnread(bot);
  return chip.startsWith("dept:") && bot.section === chip.slice("dept:".length);
}

const flat = new WeakMap<object, object>();
/** A bot as the phone's flat list lists it: in no department, so no heading is drawn for one. The same bot gives the
 * same flat one every time: a new object on each drawing would have every row of the list drawn again for one event. */
export function flatForPhone<T extends { section?: string }>(bot: T): T {
  if (!bot.section) return bot;
  let kept = flat.get(bot) as T | undefined;
  if (!kept) flat.set(bot, kept = { ...bot, section: undefined });
  return kept;
}
