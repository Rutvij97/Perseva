// The keys of a row of tabs: Left and Right move to the tab beside and choose it, Home and End the first and the last.
// Put on the element with role "tablist"; each tab inside it has role "tab", and only the chosen one is a Tab stop.
import type { KeyboardEvent } from "react";

export function tabKeys(event: KeyboardEvent<HTMLElement>): void {
  const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled])')];
  const at = tabs.indexOf(event.target as HTMLElement);
  if (at < 0 || tabs.length < 2) return;
  const next = event.key === "ArrowRight" ? (at + 1) % tabs.length : event.key === "ArrowLeft" ? (at - 1 + tabs.length) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
  if (next < 0 || next === at) return;
  event.preventDefault();
  tabs[next]!.focus();
  tabs[next]!.click();
}
