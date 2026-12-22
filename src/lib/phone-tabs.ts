// The phone's five tabs: Chats, Inbox, Calendar, Projects and You. Four of them are places the app already keeps a
// state for (the bot list, the inbox, the calendar page, the projects page); You is kept here.
import { useSyncExternalStore } from "react";

export type PhoneTab = "chats" | "inbox" | "calendar" | "projects" | "you";
export const PHONE_TABS: readonly PhoneTab[] = ["chats", "inbox", "calendar", "projects", "you"];

let youOpen = false;
const listeners = new Set<() => void>();

/** Opens or closes the You page. */
export function showPhoneYou(open: boolean): void {
  if (youOpen === open) return;
  youOpen = open;
  for (const listener of listeners) listener();
}

export function usePhoneYou(): boolean {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => youOpen, () => false);
}

export interface PhoneScreen {
  /** the You page is up */
  you: boolean;
  /** the inbox is up */
  inbox: boolean;
  /** the bot list covers the chat */
  list: boolean;
  /** the projects page is the page behind everything */
  projects: boolean;
  /** the calendar page is the page behind everything */
  calendar: boolean;
  /** a full page that is no tab is over them: settings, apps */
  covered: boolean;
}

/** The tab the phone is on, or null inside a chat or a page that is no tab, where the bar is put away. What is on top
 * wins: the inbox opens over everything, You over the rest, the bot list over a page. */
export function phoneTab(screen: PhoneScreen): PhoneTab | null {
  if (screen.covered) return null;
  if (screen.inbox) return "inbox";
  if (screen.you) return "you";
  if (screen.list) return "chats";
  if (screen.projects) return "projects";
  if (screen.calendar) return "calendar";
  return null;
}
