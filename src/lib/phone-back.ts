// Copyright (c) 2026 the Perseva authors.
// What the phone app's Back button does on this page. The app asks the page before anything else (the Android shell's
// MainActivity): going back in the web view's own history would land on the app's connect screen and load the server
// again, a blank second and a lost place.

import { isPopup, nestedLayer, topLayer } from "./top-layer";

export interface PhoneBackState {
  /** A menu, a list or a pop-up that opened over the page: Escape closes it, as on a keyboard. */
  popupOpen: boolean;
  /** One page of the phone's settings, with the list of pages behind it. */
  settingsPageOpen: boolean;
  /** One line of the inbox read in full, with the inbox's list behind it. */
  inboxReading: boolean;
  inboxOpen: boolean;
  appSettingsOpen: boolean;
  botSettingsOpen: boolean;
  computerOpen: boolean;
  activityOpen: boolean;
  inspectorOpen: boolean;
  /** One of the phone's tabs that is not Chats: You, or a page such as the calendar with the bot list put away. */
  tabPageOpen: boolean;
  /** The phone layout, with a chat on screen and the bot list behind it. */
  chatOverList: boolean;
}

export type PhoneBackStep = "popup" | "settings-page" | "inbox-reading" | "inbox" | "app-settings" | "bot-settings" | "computer" | "activity" | "inspector" | "tab" | "list";

/** The one thing Back closes or returns from, topmost first: a tab that is not Chats returns to Chats, as a chat does.
 * Null when the bot list itself is showing, and the app then
 * steps aside as any app does at its first screen. */
export function phoneBackStep(state: PhoneBackState): PhoneBackStep | null {
  if (state.popupOpen) return "popup";
  if (state.settingsPageOpen) return "settings-page";
  if (state.inboxOpen && state.inboxReading) return "inbox-reading";
  if (state.inboxOpen) return "inbox";
  if (state.appSettingsOpen) return "app-settings";
  if (state.botSettingsOpen) return "bot-settings";
  if (state.computerOpen) return "computer";
  if (state.activityOpen) return "activity";
  if (state.inspectorOpen) return "inspector";
  if (state.tabPageOpen) return "tab";
  return state.chatOverList ? "list" : null;
}

export interface PhoneBackLayer {
  /** What is drawn over everything else, when anything is. */
  top: HTMLElement | null;
  /** The phone settings' own back button, when a settings page is what is on top. */
  settingsBack: HTMLElement | null;
  /** Whether Escape is how the top layer closes. The inbox sheet hears Escape only with the focus inside it, so it closes
   * through its own state. */
  closesOnEscape: boolean;
}

export function phoneBackLayer(doc: Document): PhoneBackLayer {
  const top = topLayer(doc);
  // The button is in the page at every width and hidden above the phone's: a hidden one is not a way back.
  const settingsBack = [...(top?.querySelectorAll<HTMLElement>("[data-settings-phone-back]") ?? [])].find((button) => button.getClientRects().length > 0) ?? null;
  return { top, settingsBack, closesOnEscape: top !== null && settingsBack === null && !top.matches("[data-inbox-panel]") };
}

/** Presses Escape for the surface on top, as a keyboard would. True when something took the key: a handler that stops
 * the key or marks it handled has acted on it, even when the surface stays open (a panel stepping back a page). */
export function escapeLayer(doc: Document, top: HTMLElement): boolean {
  const view = doc.defaultView;
  if (!view) return false;
  if (top instanceof view.HTMLDialogElement) {
    // The native dialog closes on its own cancel, not on a key a script sent.
    if (top.dispatchEvent(new view.Event("cancel", { cancelable: true }))) top.close();
    return true;
  }
  // A menu or a list belongs to the control that opened it, which keeps the focus and owns the key. Anything else
  // hears the key from inside itself, so a surface that listens on its own element hears it with the focus elsewhere.
  const focused = doc.activeElement;
  const owner = focused && focused !== doc.body && (top.contains(focused) || isPopup(top)) ? focused : top;
  let reachedWindow = false;
  const reach = () => { reachedWindow = true; };
  view.addEventListener("keydown", reach);
  const unhandled = owner.dispatchEvent(new view.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  view.removeEventListener("keydown", reach);
  return !unhandled || !reachedWindow;
}

/** Whether Back may still close what is under a surface that neither took Escape nor closed: only when that surface is
 * still the one on top, and stands by itself. A confirmation inside a page has its own buttons, and closing the page
 * around it would answer a question the person was not asked. */
export function stillOnTop(doc: Document, top: HTMLElement): boolean {
  return top.isConnected && topLayer(doc) === top && !nestedLayer(top);
}

/** How long a surface gets to close on Escape, its closing animation included, before Back closes it through the
 * app's own state. */
export const PHONE_BACK_ESCAPE_MS = 400;

declare global {
  interface Window {
    /** Set by the page while it is open; the phone app calls it on Back. True: the page went back a step itself. */
    __persevaBack?: () => boolean;
  }
}
