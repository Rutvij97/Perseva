import { localStore, localSwitch } from "./local-choice";

export const NOTIFICATION_SOUNDS_KEY = "omb-notification-sounds";
export const NOTIFICATION_FEED_KEY = "omb-notification-feed";
export const FINISHED_NOTIFICATIONS_KEY = "omb-finished-notifications";
export const NOTIFICATION_TRAY_PINNED_KEY = "omb-notification-tray-pinned";

const sounds = localSwitch(NOTIFICATION_SOUNDS_KEY, true);
const feed = localSwitch(NOTIFICATION_FEED_KEY, false);
/** Per device: "done" notices only; approvals, questions and warnings always show. */
const finished = localSwitch(FINISHED_NOTIFICATIONS_KEY, true);

export const notificationSoundsEnabled = sounds.read;
export const setNotificationSounds = sounds.set;
export const useNotificationSounds = (): boolean => sounds.use();

export const notificationFeedEnabled = feed.read;
export const setNotificationFeed = feed.set;
export const useNotificationFeed = (): boolean => feed.use();

export const finishedNotificationsEnabled = finished.read;
export const setFinishedNotifications = finished.set;
export const useFinishedNotifications = (): boolean => finished.use();

/** Per device: the notification tray stays open while the person switches chats. */
export function notificationTrayPinned(): boolean {
  try {
    return localStore()?.getItem(NOTIFICATION_TRAY_PINNED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setNotificationTrayPinned(pinned: boolean): void {
  try {
    if (pinned) localStore()?.setItem(NOTIFICATION_TRAY_PINNED_KEY, "1");
    else localStore()?.removeItem(NOTIFICATION_TRAY_PINNED_KEY);
  } catch {
    // Storage can be full or blocked; the pin still holds for this session.
  }
}
