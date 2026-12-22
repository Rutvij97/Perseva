import { DEFAULT_FOLLOW_UP, type FollowUpDefault } from "../../shared/follow-up";
import { isMacPlatform } from "./keyboard-shortcuts";
import { localChoice } from "./local-choice";
import type { SendKey } from "./send-key";

/** What Enter does while a bot works: steer the message into the running turn, or queue it. On this device only. */
export const FOLLOW_UP_KEY = "omb-follow-up";

export function parseFollowUpDefault(value: string | null | undefined): FollowUpDefault {
  return value === "queue" || value === "steer" ? value : DEFAULT_FOLLOW_UP;
}

/** Ctrl/⌘ with the send key does the other one; when Ctrl/⌘+Enter is the send key, Shift joins it. */
export function alternateSend(event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "shiftKey">, mode: SendKey): boolean {
  const mod = event.ctrlKey || event.metaKey;
  return mode === "mod-enter" ? mod && event.shiftKey : mod;
}

export function alternateSendLabel(mode: SendKey, mac: boolean = isMacPlatform()): string {
  const mod = mac ? "⌘" : "Ctrl";
  return mode === "mod-enter" ? `${mod}+Shift+Enter` : `${mod}+Enter`;
}

const choice = localChoice<FollowUpDefault>(FOLLOW_UP_KEY, (stored) => parseFollowUpDefault(stored), (kept) => kept, () => DEFAULT_FOLLOW_UP);

export const readFollowUpDefault = choice.read;
export const setFollowUpDefault = choice.set;
export const useFollowUpDefault = (): FollowUpDefault => choice.use();
